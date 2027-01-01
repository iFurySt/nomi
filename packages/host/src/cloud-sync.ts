import type {
  DiagnosticPreview,
  DiagnosticReport,
} from "../../core/src/sync/diagnostics";
import { SyncDiagnostics } from "./sync-diagnostics";
import type { DesktopDiagnostics } from "./desktop-diagnostics";
import type { SyncFetch } from "./sync-client";
import { mkdir, readdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { randomUUID, createHash } from "node:crypto";
import { atomicFile, regularFile } from "./document-files";
import type { CanvasDocument } from "../../core/src/canvas/document";
import { SyncDeviceCache } from "./sync-device-cache";
import { SyncBrowserLogin } from "./sync-browser-login";
import type { SyncLogin } from "../../core/src/sync/protocol";
import {
  SyncClient,
  SyncAPIError,
  syncServerURL,
  syncWebsiteURL,
} from "./sync-client";
import { SyncEngine, type SyncBinding, type SyncLocalIO } from "./sync-engine";
import { SyncSchedule } from "../../core/src/sync/schedule";
import { SYNC_POLICY } from "../../core/src/sync/protocol";
import type {
  CloudSyncStatus,
  NoteShare,
  ShareAction,
  ReviewDecision,
} from "../../core/src/sync/settings";

export interface SyncSecretCodec {
  encrypt(text: string): Buffer | Promise<Buffer>;
  decrypt(bytes: Buffer): string | Promise<string>;
}
interface Account {
  server: string;
  user: string;
  email: string;
  sessionId: string;
  token: string;
}
interface Config {
  deviceId: string;
  server?: string;
  enabled: boolean;
  binding?: SyncBinding;
  confirmAccountMerge?: boolean;
  // A confirmed deletion can finish its local cleanup after a restart.
  deletedBindings?: string[];
  pendingSince?: number;
  lastStarted?: number;
  retryAt?: number;
  retryFailures?: number;
}
interface Options {
  version?: string;
  diagnostics?: Pick<DesktopDiagnostics, "record">;
  folder: string;
  deviceName: string;
  codec: SyncSecretCodec;
  local: SyncLocalIO;
  library(): Promise<string>;
  prepareConnection(): Promise<void>;
  backup(): Promise<void>;
  now?: () => number;
  request?: SyncFetch;
}
/** Host-owned settings and scheduler. Login credentials never enter portable documents. */
export class CloudSyncHost {
  private config!: Config;
  private devices!: SyncDeviceCache;
  private deviceScope() {
    return (
      this.account &&
      JSON.stringify([
        this.account.server,
        this.account.user,
        this.account.sessionId,
      ])
    );
  }
  private browserLogin?: SyncBrowserLogin;
  private account?: Account;
  private client?: SyncClient;
  private engine?: SyncEngine;
  private schedule = new SyncSchedule();
  private lastInput = -Infinity;
  private firstDeferredPoll?: number;
  private lastPull = -Infinity;
  private lastSweep = -Infinity;
  private lastSyncedAt?: number;
  private dirty = true;
  private foreground = true;
  private error?: string;
  private authExpired = false;
  private needsLibraryChoice = false;
  private work?: Promise<void>;
  private timer?: ReturnType<typeof setInterval>;
  private readonly shutdown = new AbortController();
  private readonly observations = new Set<Promise<void>>();
  private disposal?: Promise<void>;
  private actionBusy = false;
  private now: () => number;
  private constructor(private options: Options) {
    this.now = options.now ?? Date.now;
    const request = options.request ?? fetch;
    this.options = {
      ...options,
      request: (url, init) => {
        const signal = this.shutdown.signal;
        signal.throwIfAborted();
        return request(url, {
          ...init,
          signal: init.signal ? AbortSignal.any([init.signal, signal]) : signal,
        });
      },
    };
  }
  static async open(options: Options) {
    const host = new CloudSyncHost(options);
    await mkdir(options.folder, { recursive: true, mode: 0o700 });
    try {
      host.config = JSON.parse(
        (
          await regularFile(join(options.folder, "settings.json"), 32 * 1024)
        ).toString(),
      );
      if (
        typeof host.config.enabled !== "boolean" ||
        !/^device\.[\w.-]+$/.test(host.config.deviceId)
      )
        throw Error("同步设置损坏。");
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
      host.config = { enabled: false, deviceId: `device.${randomUUID()}` };
      await host.save();
    }
    if (host.config.deletedBindings) await host.finishAccountDeletion();
    try {
      host.account = JSON.parse(
        await options.codec.decrypt(
          await regularFile(join(options.folder, "account.enc"), 16 * 1024),
        ),
      );
      if (
        !host.account ||
        !host.account.user ||
        !host.account.token ||
        syncServerURL(host.account.server) !== host.account.server
      )
        throw Error("同步登录信息无效。");
      host.client = new SyncClient(
        host.account.server,
        host.account.token,
        host.options.request,
      );
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "ENOENT") {
        host.error = "无法读取同步登录信息，请重新登录。";
        host.authExpired = true;
      }
    }
    for (const key of [
      "pendingSince",
      "lastStarted",
      "retryAt",
      "retryFailures",
    ] as const) {
      const value = host.config[key];
      if (
        value !== undefined &&
        (typeof value !== "number" || !Number.isFinite(value) || value < 0)
      )
        throw Error("同步调度状态损坏，请保留设置以恢复。");
    }
    if (host.config.server)
      host.config.server = syncServerURL(host.config.server);
    else if (host.account) {
      host.config.server = host.account.server;
      await host.save();
    }
    host.schedule.firstPending = host.config.pendingSince;
    host.schedule.lastStarted = host.config.lastStarted ?? -Infinity;
    host.schedule.retryAt = host.config.retryAt ?? 0;
    host.schedule.failures = host.config.retryFailures ?? 0;
    host.devices = await SyncDeviceCache.open(
      join(options.folder, "devices.enc"),
      options.codec,
      host.deviceScope(),
    );
    return host;
  }
  private async save() {
    await atomicFile(
      join(this.options.folder, "settings.json"),
      JSON.stringify(this.config),
    );
  }
  private async saveSchedule() {
    const values = {
      pendingSince: this.schedule.firstPending,
      lastStarted: Number.isFinite(this.schedule.lastStarted)
        ? this.schedule.lastStarted
        : undefined,
      retryAt: this.schedule.retryAt,
      retryFailures: this.schedule.failures,
    };
    if (
      Object.entries(values).every(
        ([key, value]) => this.config[key as keyof Config] === value,
      )
    )
      return;
    this.config = { ...this.config, ...values };
    await this.save();
  }
  private poll() {
    // A slow pull owns its deadline. No timer or focus event should enqueue
    // another waiter, and an idle second does not need a filesystem lookup.
    if (this.work || this.shutdown.signal.aborted) return;
    const now = this.now();
    if (
      this.engine &&
      !this.dirty &&
      now - this.lastSweep < SYNC_POLICY.sweepMs &&
      now - this.lastPull <
        (this.foreground
          ? SYNC_POLICY.foregroundPullMs
          : SYNC_POLICY.backgroundPullMs) &&
      now < this.schedule.deadline()
    )
      return;
    // Avoid a full local sweep just as the next candidate is being typed.
    // Keep a bound even for uninterrupted typing. Explicit sync bypasses poll.
    if (
      now - this.lastInput < SYNC_POLICY.quietMs &&
      now < this.schedule.deadline()
    ) {
      this.firstDeferredPoll ??= now;
      if (now - this.firstDeferredPoll < SYNC_POLICY.quietMs) return;
    }
    this.firstDeferredPoll = undefined;
    void this.tick().catch(() => {
      this.error = "同步设置暂未保存，将自动重试。";
    });
  }
  start() {
    if (this.timer || this.shutdown.signal.aborted) return;
    this.timer = setInterval(() => this.poll(), 1000);
    this.timer.unref();
    this.poll();
  }
  stop() {
    this.browserLogin?.cancel();
    if (this.timer) clearInterval(this.timer);
    this.timer = undefined;
  }
  dispose() {
    if (this.disposal) return this.disposal;
    this.stop();
    this.shutdown.abort();
    this.disposal = (async () => {
      await Promise.allSettled([this.work, ...this.observations]);
      // A save can arrive while the prior observation was being persisted.
      await this.engine?.flushObservations();
      await this.engine?.diagnostics.flush();
    })();
    return this.disposal;
  }
  activity() {
    this.lastInput = this.now();
    this.schedule.activity(this.lastInput);
  }
  saved(document?: CanvasDocument) {
    if (this.shutdown.signal.aborted) return;
    if (document && this.engine && !this.actionBusy) {
      const engine = this.engine,
        binding = this.config.binding;
      const pending = this.options
        .library()
        .then(async (path) => {
          if (
            this.actionBusy ||
            this.engine !== engine ||
            !binding ||
            binding.library !== path
          )
            return;
          if (engine.diagnostics.verboseUntil > Date.now())
            engine.diagnostics.record("save");
          engine.observeSaved(document);
          await engine.flushObservations();
        })
        .catch(() => {
          this.error = "同步队列暂未保存，将自动重试。";
        });
      this.observations.add(pending);
      void pending.then(() => this.observations.delete(pending));
    }
    this.dirty = true;
    if (!this.authExpired) this.schedule.paused = false;
    this.schedule.activity(this.now());
  }
  wake() {
    this.lastPull = -Infinity;
    this.dirty = true;
    this.poll();
  }
  focus(foreground: boolean) {
    this.foreground = foreground;
    if (foreground) this.wake();
  }
  online(value: boolean) {
    this.schedule.online = value;
    if (value) this.wake();
  }
  get status(): CloudSyncStatus {
    const conflicts = this.engine?.conflictCount ?? 0;
    return {
      enabled: this.config.enabled,
      undoReviewId:
        this.account && !this.authExpired
          ? this.engine?.undoReviewId
          : undefined,
      ...(conflicts && !this.authExpired && this.account
        ? {
            reviewId: this.engine?.reviewId,
            reviewTargets: this.engine?.reviewTargets,
          }
        : {}),
      devices: this.authExpired ? undefined : this.devices?.value,
      signingIn: !!this.browserLogin,
      needsLibraryChoice:
        !!this.account &&
        !this.authExpired &&
        (this.needsLibraryChoice || this.config.confirmAccountMerge),
      confirmAccountMerge: this.config.confirmAccountMerge,
      server: syncWebsiteURL(this.config.server ?? this.account?.server ?? ""),
      account: this.account
        ? {
            email: this.account.email,
            server: this.account.server,
            sessionId: this.account.sessionId,
          }
        : undefined,
      binding: this.config.binding
        ? {
            space: this.config.binding.space,
            library: this.config.binding.library,
          }
        : undefined,
      phase: this.authExpired
        ? "auth"
        : !this.account
          ? "off"
          : this.error
            ? "error"
            : conflicts
              ? "conflict"
              : this.work
                ? "syncing"
                : !this.config.enabled ||
                    this.schedule.firstPending !== undefined
                  ? "pending"
                  : "ready",
      error: this.error,
      lastSyncedAt: this.lastSyncedAt,
      conflicts,
    };
  }
  private unboundLog = new SyncDiagnostics();
  private preview?: {
    snapshot: DiagnosticPreview;
    client?: SyncClient;
    engine?: SyncEngine;
  };
  private receipt?: { id: string; client: SyncClient };
  private sending = false;
  async previewDiagnostics(action?: unknown): Promise<DiagnosticPreview> {
    const log = this.engine?.diagnostics ?? this.unboundLog;
    if (action === "clear") await log.clear();
    else if (action === "verbose") log.verboseUntil = Date.now() + 30 * 60000;
    else if (action === "normal") log.verboseUntil = 0;
    else if (action !== undefined) throw Error("Invalid diagnostics action");
    if (log !== (this.engine?.diagnostics ?? this.unboundLog))
      throw Error("Sync binding changed");
    const phase = this.status.phase;
    const version = this.options.version ?? "";
    const platform = process.platform;
    const report: DiagnosticReport = {
      schema: 1,
      at: Date.now(),
      version: /^\d{1,6}\.\d{1,6}\.\d{1,6}$/.test(version) ? version : "0.0.0",
      platform:
        platform === "darwin" || platform === "win32" || platform === "linux"
          ? platform
          : "other",
      phase,
      events: log.events,
      ...(this.engine?.diagnosticState() ?? {
        initialized: false,
        baseline: 0,
        cursor: 0,
        pending: false,
        conflicts: 0,
        structural: false,
        items: [],
      }),
    };
    const snapshot: DiagnosticPreview = {
      report,
      token: randomUUID(),
      verboseUntil: log.verboseUntil,
      destination:
        this.account && !this.authExpired ? this.status.server : undefined,
      lastId:
        this.receipt?.client === this.client ? this.receipt?.id : undefined,
    };
    this.preview = { snapshot, client: this.client, engine: this.engine };
    return structuredClone(snapshot);
  }
  async sendDiagnostics(token: unknown) {
    const frozen = this.preview;
    const client = this.requireClient();
    if (
      this.sending ||
      !frozen ||
      frozen.snapshot.token !== token ||
      !frozen.snapshot.destination ||
      frozen.client !== client ||
      frozen.engine !== this.engine ||
      this.authExpired ||
      this.actionBusy ||
      this.browserLogin
    )
      throw Error("Refresh diagnostic preview");
    this.sending = true;
    try {
      const id = await client.sendDiagnostics(frozen.snapshot.report);
      if (this.client !== client || this.engine !== frozen.engine)
        throw Error("Sync account changed");
      this.receipt = { id, client };
      if (this.preview === frozen) this.preview = undefined;
      return { ...frozen.snapshot, lastId: id };
    } finally {
      this.sending = false;
    }
  }
  async wechat(request: import("./publishing/wechat").WechatRequest) {
    if (
      !this.client ||
      this.authExpired ||
      this.account?.server !== "https://nomi.ifuryst.com/api"
    )
      return { http: 401 };
    const client = this.client;
    try {
      const result = await client.wechat(request);
      return this.client === client ? result : undefined;
    } catch (error) {
      if (error instanceof SyncAPIError) return { http: error.status };
      return undefined;
    }
  }
  private requireClient() {
    if (!this.client || !this.account) throw Error("请先登录云同步。");
    return this.client;
  }
  private async detachEngine() {
    const engine = this.engine;
    this.preview = undefined;
    this.receipt = undefined;
    this.unboundLog = new SyncDiagnostics();
    this.engine = undefined;
    await engine?.diagnostics.flush();
  }
  private async attach() {
    const binding = this.config.binding;
    if (!binding) return;
    if (binding.library !== (await this.options.library()))
      throw Error("文稿目录已改变，请切回原目录或重新绑定云同步。");
    if (
      !this.account ||
      binding.user !== this.account.user ||
      binding.server !== this.account.server
    )
      throw Error("云同步账号与资料库不匹配。");
    if (!this.engine) {
      const key = createHash("sha256")
        .update(JSON.stringify(binding))
        .digest("hex");
      this.engine = await SyncEngine.open(
        join(this.options.folder, "bindings", key),
        binding,
        this.requireClient(),
        this.options.local,
      );
    }
  }
  private async exclusive<T>(
    run: () => Promise<T>,
    waitMs?: number,
  ): Promise<T> {
    if (this.actionBusy) throw Error("请等待当前同步操作完成。");
    this.actionBusy = true;
    try {
      // Limit only admission. A rejected click must never run later.
      if (this.work && waitMs) {
        let timer: ReturnType<typeof setTimeout> | undefined;
        try {
          await Promise.race([
            this.work,
            new Promise<never>((_, reject) => {
              timer = setTimeout(
                () =>
                  reject(Error("后台仍在同步，本次选择未应用，请稍后重试。")),
                waitMs,
              );
            }),
          ]);
        } finally {
          clearTimeout(timer);
        }
      } else await this.work;
      if (this.config.deletedBindings) await this.finishAccountDeletion();
      return await run();
    } finally {
      this.actionBusy = false;
    }
  }
  async configure(server: unknown) {
    return this.exclusive(async () => {
      if (typeof server !== "string" || server.length > 2048)
        throw Error("服务地址无效。");
      const url = syncWebsiteURL(server);
      if (
        !this.authExpired &&
        this.account &&
        syncWebsiteURL(this.account.server) !== url
      )
        throw Error("请先从左下角退出登录，再更换服务地址。");
      if (
        url !== this.status.server &&
        this.browserLogin &&
        !this.browserLogin.cancel()
      )
        throw Error("Please wait a moment and try again.");
      if (this.authExpired && url !== this.status.server)
        await this.clearLocalSession();
      this.config.server = url;
      await this.save();
      return this.status;
    });
  }
  async login(server: string, email: string, password: string) {
    return this.exclusive(async () => {
      if (
        typeof server !== "string" ||
        typeof email !== "string" ||
        typeof password !== "string" ||
        email.length > 254 ||
        password.length > 72
      )
        throw Error("登录信息无效。");
      const url = syncServerURL(server);
      const login = await new SyncClient(
        url,
        undefined,
        this.options.request,
      ).login(email, password, this.config.deviceId, this.options.deviceName);
      return this.acceptLogin(url, login);
    });
  }
  async signIn(open: (url: string) => Promise<void>, development: boolean) {
    if (this.browserLogin) {
      await this.browserLogin.reopen(open);
      return false;
    }
    const flow = (this.browserLogin = new SyncBrowserLogin(
      this.options.request,
    ));
    try {
      const result = await flow.run(
        this.status.server!,
        this.config.deviceId,
        this.options.deviceName,
        development,
        open,
      );
      await this.exclusive(() => this.acceptLogin(result.server, result.login));
      return true;
    } finally {
      if (this.browserLogin === flow) this.browserLogin = undefined;
    }
  }
  cancelSignIn() {
    this.browserLogin?.cancel();
    return this.status;
  }
  private async acceptLogin(url: string, login: SyncLogin) {
    const previousClient = this.client,
      previousSession = this.account?.sessionId;
    if (
      !login.user?.id ||
      !login.user.email ||
      !login.token ||
      !login.sessionId
    )
      throw Error("Invalid sign-in response.");
    // Encrypt before making a newly logged-in account persistent or enabling network work.
    const account: Account = {
      server: url,
      user: login.user.id,
      email: login.user.email,
      sessionId: login.sessionId,
      token: login.token,
    };
    const encrypted = await this.options.codec.encrypt(JSON.stringify(account));
    await atomicFile(join(this.options.folder, "account.enc"), encrypted);
    if (
      this.config.binding &&
      (this.config.binding.server !== url ||
        this.config.binding.user !== account.user)
    ) {
      this.config.confirmAccountMerge = true;
      this.config.binding = undefined;
      this.config.enabled = false;
    }
    this.config.server = syncWebsiteURL(url);
    this.account = account;
    this.needsLibraryChoice = false;
    await this.devices.reset(this.deviceScope());
    this.client = new SyncClient(url, login.token, this.options.request);
    await this.detachEngine();
    this.authExpired = false;
    this.error = undefined;
    this.schedule.paused = false;
    this.schedule.succeeded();
    await this.saveSchedule();
    await this.save();
    await this.attach();
    // Rotate this installation's session without leaving duplicate active devices behind.
    if (
      previousClient &&
      previousSession &&
      previousSession !== account.sessionId
    ) {
      try {
        await previousClient.revoke(previousSession);
      } catch {}
    }
    return this.status;
  }
  private async finishAccountDeletion() {
    const keys = this.config.deletedBindings;
    if (
      !keys ||
      !Array.isArray(keys) ||
      !keys.every(
        (key) => typeof key === "string" && /^[a-f0-9]{64}$/.test(key),
      )
    )
      throw Error("Invalid sync cleanup state.");
    await this.save();
    await this.devices?.reset();
    await rm(join(this.options.folder, "account.enc"), { force: true });
    await rm(join(this.options.folder, "devices.enc"), { force: true });
    for (const key of keys)
      await rm(join(this.options.folder, "bindings", key), {
        recursive: true,
        force: true,
      });
    delete this.config.deletedBindings;
    await this.save();
  }
  private async accountBindings(account: Account) {
    const root = join(this.options.folder, "bindings");
    const entries = await readdir(root, { withFileTypes: true }).catch((e) => {
      if (e.code === "ENOENT") return [];
      throw e;
    });
    const keys: string[] = [];
    for (const entry of entries) {
      if (!entry.isDirectory() || !/^[a-f0-9]{64}$/.test(entry.name)) continue;
      const file = await regularFile(
        join(root, entry.name, "state.json"),
        40 * 1024 * 1024,
      ).catch((e) => {
        if (e.code === "ENOENT") return undefined;
        throw e;
      });
      if (!file) continue;
      const binding = JSON.parse(file.toString()).binding as SyncBinding;
      if (binding?.server === account.server && binding.user === account.user)
        keys.push(entry.name);
    }
    return keys;
  }
  async deleteAccount(sessionId: unknown) {
    return this.exclusive(async () => {
      const account = this.account;
      if (
        !account ||
        account.sessionId !== sessionId ||
        this.browserLogin ||
        this.authExpired
      )
        throw Error("Sign in again before deleting this account.");
      const client = this.requireClient();
      if (this.engine) await this.engine.flushObservations();
      const keys = await this.accountBindings(account);
      const providers = await client.identities().catch(() => undefined);
      await client.deleteAccount();
      this.account = undefined;
      this.client = undefined;
      await this.detachEngine();
      this.lastSyncedAt = undefined;
      this.error = undefined;
      this.authExpired = false;
      this.schedule = new SyncSchedule();
      this.config = {
        deviceId: this.config.deviceId,
        server: this.config.server,
        enabled: false,
        confirmAccountMerge: true,
        deletedBindings: keys,
      };
      let cleanupPending = false;
      try {
        await this.finishAccountDeletion();
      } catch {
        this.config.deletedBindings = keys;
        cleanupPending = true;
      }
      return {
        deleted: true as const,
        appleInstructions:
          !Array.isArray(providers) || providers.includes("apple"),
        cleanupPending,
      };
    });
  }
  private async clearLocalSession() {
    this.config.enabled = false;
    await this.save();
    await rm(join(this.options.folder, "account.enc"), { force: true });
    this.account = undefined;
    this.needsLibraryChoice = false;
    await this.devices.reset();
    this.client = undefined;
    await this.detachEngine();
    this.error = undefined;
    this.authExpired = false;
  }
  async logout() {
    this.cancelSignIn();
    return this.exclusive(async () => {
      const client = this.client,
        session = this.account?.sessionId;
      await this.clearLocalSession();
      // Local logout always works offline; a live server additionally revokes this device token.
      if (client && session) {
        try {
          await client.revoke(session);
        } catch {}
      }
      return this.status;
    });
  }
  spaces() {
    return this.requireClient().spaces();
  }
  async sessions() {
    const client = this.requireClient(),
      sessionId = this.account?.sessionId;
    return this.devices.refresh(async () => {
      const sessions = await client.sessions();
      return sessions.map((session) => ({
        ...session,
        current: session.id === sessionId,
      }));
    });
  }
  async revoke(id: string) {
    return this.exclusive(async () => {
      await this.requireClient().revoke(id);
      await this.devices.remove(id);
      if (id === this.account?.sessionId) {
        this.authExpired = true;
        this.schedule.paused = true;
      }
      return this.status;
    });
  }
  async bind(mode: "upload" | "download", space?: string, confirmed = false) {
    return this.exclusive(() => this.bindLibrary(mode, space, confirmed));
  }
  private async bindLibrary(
    mode: "upload" | "download",
    space?: string,
    confirmed = false,
    onlyIfEmpty = false,
  ) {
    const client = this.requireClient();
    if (mode !== "upload" && mode !== "download") throw Error("同步方式无效。");
    if (mode === "download" && (!space || typeof space !== "string"))
      throw Error("请选择云端资料库。");
    if (this.config.confirmAccountMerge && !confirmed)
      throw Error("请确认将本机文稿同步到此账号。");
    // Take a recovery snapshot before joining the libraries.
    await this.options.backup();
    const library = await this.options.library();
    const target =
      mode === "upload"
        ? (await client.createSpace(this.options.deviceName, onlyIfEmpty)).id
        : space!;
    const binding: SyncBinding = {
      server: this.account!.server,
      user: this.account!.user,
      space: target,
      library,
    };
    const key = createHash("sha256")
      .update(JSON.stringify(binding))
      .digest("hex");
    await this.engine?.diagnostics.flush();
    const engine = await SyncEngine.open(
      join(this.options.folder, "bindings", key),
      binding,
      client,
      this.options.local,
    );
    await engine.initialize(mode);
    this.config = {
      ...this.config,
      binding,
      enabled: true,
      confirmAccountMerge: undefined,
    };
    await this.save();
    this.needsLibraryChoice = false;
    this.preview = undefined;
    this.receipt = undefined;
    this.engine = engine;
    this.schedule.succeeded();
    this.schedule.clear();
    this.schedule.paused = false;
    this.schedule.lastStarted = -Infinity;
    await this.saveSchedule();
    this.dirty = true;
    this.error = undefined;
    this.lastPull = -Infinity;
    return this.status;
  }
  private async connectLibrary() {
    if (this.config.binding) {
      await this.attach();
      this.config.enabled = true;
      await this.save();
      return;
    }
    const spaces = await this.requireClient().spaces();
    if (spaces.length > 1) {
      this.needsLibraryChoice = true;
      return;
    }
    await this.options.prepareConnection();
    await this.bindLibrary(
      spaces.length ? "download" : "upload",
      spaces[0]?.id,
      false,
      true,
    );
  }
  async enabled(value: boolean) {
    return this.exclusive(async () => {
      if (value) {
        this.requireClient();
        if (!this.config.binding) throw Error("请先选择资料库。");
        await this.attach();
      }
      this.config.enabled = value;
      await this.save();
      if (value) {
        if (!this.authExpired) this.schedule.paused = false;
        this.dirty = true;
        this.lastPull = -Infinity;
        this.error = undefined;
      }
      return this.status;
    });
  }
  async conflict() {
    await this.attach();
    return this.engine?.status.conflict;
  }
  async noteReview(key: string) {
    await this.attach();
    return this.engine?.noteReview(key);
  }
  async undoReview(id: string) {
    return this.exclusive(async () => {
      await this.attach();
      if (!this.engine) throw Error("尚未绑定资料库。");
      await this.engine.undoReview(id);
      this.dirty = true;
      return this.status;
    });
  }
  async resolve(
    choices: Record<string, "local" | "remote">,
    structural?: "local" | "remote",
    reviewId?: string,
    target?: ReviewDecision,
  ) {
    return this.exclusive(async () => {
      await this.attach();
      if (!this.engine) throw Error("尚未绑定资料库。");
      await this.engine.resolve(choices, structural, reviewId, target);
      this.error = undefined;
      this.dirty = true;
      this.schedule.paused = false;
      return this.status;
    }, 4000);
  }
  async noteShare(
    action: ShareAction,
    noteId: string,
    sessionId?: unknown,
    space?: unknown,
    revision?: unknown,
  ): Promise<NoteShare> {
    const account = this.account;
    const binding = this.config.binding;
    if (!account || this.authExpired) return { issue: "account" };
    if (
      !binding ||
      this.config.confirmAccountMerge ||
      this.needsLibraryChoice ||
      (action !== "shareStatus" &&
        (sessionId !== account.sessionId || space !== binding.space))
    )
      return { issue: "sync" };
    if (action === "shareCreate" && this.config.enabled) await this.tick(true);
    return this.exclusive<NoteShare>(async () => {
      if (
        account !== this.account ||
        binding !== this.config.binding ||
        this.authExpired
      )
        return { issue: "sync" };
      await this.attach();
      const engine = this.engine;
      if (!engine) return { issue: "sync" };
      if (action === "shareCreate") {
        const doc = await this.options.local.read();
        if (
          !this.config.enabled ||
          this.error ||
          engine.conflictCount ||
          doc.revision !== revision ||
          !doc.notes.some((n) => n.id === noteId) ||
          (await engine.hasChanges())
        )
          return { issue: "sync" };
      }
      try {
        const share = await this.requireClient().noteShare(
          binding.space,
          noteId,
          action,
          engine.status.cursor,
        );
        return { sessionId: account.sessionId, space: binding.space, ...share };
      } catch (error) {
        if (error instanceof SyncAPIError) {
          if (error.status === 401) return { issue: "account" };
          if (error.status === 404) return { issue: "unsupported" };
          if (error.status === 409) return { issue: "sync" };
        }
        throw error;
      }
    }, 4000);
  }
  async noteHistory(id: string, offset: number, cursor?: number) {
    await this.attach();
    const engine = this.engine;
    if (!engine || !this.account || !this.config.binding)
      return {
        unavailable: "account",
        cursor: 0,
        changes: [],
        limited: false,
      } as const;
    const page = await engine.noteHistory(id, offset, cursor);
    if (engine !== this.engine) throw Error("Cloud library changed");
    return page;
  }
  async historyItems() {
    await this.attach();
    if (!this.config.binding) throw Error("尚未绑定资料库。");
    const snapshot = await this.requireClient().snapshot(
      this.config.binding.space,
    );
    const local = await this.options.local.read();
    return {
      notes: local.notes.map((n) => ({ id: n.id, title: n.title })),
      blocks: snapshot.records
        .filter((r) => r.kind === "block")
        .map((r) => ({
          id: r.id,
          version: r.version,
          deleted: r.deleted,
          title:
            typeof r.data?.source === "string"
              ? r.data.source.split("\n").find(Boolean)?.slice(0, 60) || r.id
              : r.id,
        })),
    };
  }
  async history(id: string, before = 0) {
    await this.attach();
    if (!this.config.binding) throw Error("尚未绑定资料库。");
    return this.requireClient().history(
      this.config.binding.space,
      "block",
      id,
      before,
    );
  }
  async restore(
    id: string,
    version: number,
    expectedVersion: number,
    noteId?: string,
  ) {
    return this.exclusive(async () => {
      await this.attach();
      if (!this.engine || !this.config.binding) throw Error("尚未绑定资料库。");
      const versions = await this.requireClient().history(
        this.config.binding.space,
        "block",
        id,
        version + 1,
        1,
      );
      if (versions[0]?.version !== version)
        throw Error("该历史版本已不在保留范围内。");
      await this.options.backup();
      await this.engine.restoreBlock(versions[0], expectedVersion, noteId);
      this.dirty = true;
      this.error = undefined;
      return this.status;
    });
  }
  async tick(manual = false): Promise<void> {
    if (this.shutdown.signal.aborted) return;
    if (this.work) {
      await this.work;
      if (manual) return this.tick(true);
      return;
    }
    if (
      this.actionBusy ||
      !this.client ||
      this.browserLogin ||
      this.config.confirmAccountMerge ||
      this.needsLibraryChoice ||
      this.authExpired ||
      !this.schedule.online
    )
      return;
    const run = async () => {
      const now = this.now();
      if (this.schedule.paused || now < this.schedule.retryAt) return;
      try {
        if (!this.config.binding || !this.config.enabled) {
          await this.connectLibrary();
          if (!this.config.binding) return;
        }
        await this.attach();
        if (!this.engine) return;
        if (
          this.dirty ||
          manual ||
          now - this.lastSweep >= SYNC_POLICY.sweepMs
        ) {
          this.dirty = false;
          this.lastSweep = now;
          if (await this.engine.hasChanges()) {
            if (this.schedule.firstPending === undefined)
              this.schedule.changed(now);
          } else this.schedule.clear();
        }

        // Give the last review decision a short undo window before publishing.
        if (!manual && this.engine.undoReviewId) return;
        const upload = now >= this.schedule.deadline(manual);
        if (
          !manual &&
          !upload &&
          now - this.lastPull <
            (this.foreground
              ? SYNC_POLICY.foregroundPullMs
              : SYNC_POLICY.backgroundPullMs)
        )
          return;
        if (upload) this.schedule.started(now);
        // A file watcher may publish a saved edit between the initial clean
        // check and the pull. Explicit sync must still check for writes after
        // pulling. Background polls retain the read-only fast path.
        const result = await this.engine.run(manual || upload);
        this.lastPull = this.now();
        this.schedule.succeeded();
        this.error = undefined;
        if (result === false) return; // Idle poll. The sweep and saved callbacks track local edits.
        if (!(await this.engine.hasChanges())) {
          this.schedule.clear();
          this.lastSyncedAt = this.now();
        } else if (this.schedule.firstPending === undefined)
          this.schedule.changed(this.now());
      } catch (e) {
        if (this.shutdown.signal.aborted) return;
        const busy = e instanceof Error && e.message.startsWith("EDITOR_BUSY:");
        (this.engine?.diagnostics ?? this.unboundLog).record(
          busy ? "editor.busy" : "sync.failed",
          { status: e instanceof SyncAPIError ? e.status : undefined },
        );
        // The edit started after a background pull. Its cursor hasn't been
        // acknowledged. Retry after input settles, without reporting an outage.
        if (
          !manual &&
          e instanceof Error &&
          e.message.startsWith("EDITOR_BUSY:")
        ) {
          this.schedule.inFlight = false;
          this.lastPull = -Infinity;
          this.dirty = true;
          this.activity();
          return;
        }
        this.error =
          e instanceof SyncAPIError
            ? e.status === 401
              ? "登录已过期，请重新登录。"
              : e.status === 429
                ? "请求较多，稍后自动重试。"
                : e.status >= 500
                  ? "同步服务暂时不可用，将自动重试。"
                  : e.message
            : e instanceof Error
              ? e.message
              : "同步暂时不可用。";
        this.schedule.failed(
          this.now(),
          e instanceof SyncAPIError ? e.retryAfterMs : 0,
        );
        if (
          e instanceof SyncAPIError &&
          (e.status === 401 ||
            (e.status >= 400 &&
              e.status < 500 &&
              e.status !== 429 &&
              e.code !== "reset_required" &&
              e.status !== 409))
        ) {
          this.schedule.paused = true;
          this.authExpired = e.status === 401;
        }
      }
    };
    const started = performance.now();
    this.work = run().finally(() => this.saveSchedule());
    try {
      await this.work;
    } finally {
      this.work = undefined;
      const elapsed = performance.now() - started;
      if (elapsed >= 5000)
        this.options.diagnostics?.record("sync.slow", elapsed);
    }
  }
}
