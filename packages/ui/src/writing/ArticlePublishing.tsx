import * as Popover from "@radix-ui/react-popover";
import { useRef, useState } from "react";
import {
  latestAttempt,
  publishingChannels,
  type Publication,
  type PublishAttempt,
  type PublishRequest,
  type PublishState,
  type Channel,
  type PublishTarget,
} from "@nomi/core";
import { useLanguage } from "../i18n/language";
import {
  ArrowLeft,
  ChevronDown,
  History,
  RefreshCw,
  RotateCw,
  Send,
  SlidersHorizontal,
} from "../components/icons";
import { HintButton, Tooltip } from "../components/Tooltip";
import "./article-publishing.css";

const names = {
  substack: "Substack",
  blog: "Blog",
  wechat: "WeChat Official Account",
};
const actions = {
  draft: "Save draft",
  push: "Push to Git",
  publish: "Submit for publication",
};
const labels = {
  draft: "Draft saved",
  pushed: "Pushed to Git",
  submitted: "Submitted · check the channel for results",
  failed: "Failed",
  sending: "Sending…",
  unknown: "Needs review",
};

const failures = {
  draft: "Draft failed",
  push: "Push failed",
  publish: "Publish failed",
};
function statusLabel(item: PublishAttempt) {
  if (item.status === "failed") return failures[item.action];
  if (item.status === "submitted") return "Submitted";
  return labels[item.status];
}

function ChannelMark({ channel }: { channel: Channel }) {
  return (
    <span className="publish-mark" data-channel={channel} aria-hidden="true">
      {channel === "blog" ? "🕶️" : null}
    </span>
  );
}

export function ArticlePublishing({
  address,
  title,
}: {
  address: Publication;
  title: string;
}) {
  const { t, language } = useLanguage();
  const [history, setHistory] = useState(false);
  const [state, setState] = useState<PublishState>();
  const [pending, setPending] = useState<PublishRequest["method"]>();
  const [error, setError] = useState("");
  const [channels, setChannels] = useState<Channel[]>([]);
  const [publish, setPublish] = useState(false);
  const active = useRef(false);
  const busy = !!pending || !!state?.busy;
  async function run(req: PublishRequest) {
    if (active.current) return;
    active.current = true;
    setError("");
    setPending(req.method);
    try {
      const reply = await window.nomiDesktop!.publishArticle!(req);
      if (!reply.ok) {
        setError(reply.issue);
        setState(undefined);
        return;
      }
      setState(reply.state);
      if (req.method === "send" || req.method === "retry") setHistory(true);
    } catch {
      setError("Could not access local publishing data.");
      setState(undefined);
    } finally {
      active.current = false;
      setPending(undefined);
      setChannels([]);
      setPublish(false);
    }
  }
  const attempts = state?.attempts ?? [];
  const today = new Date().toDateString();
  const targets: PublishTarget[] = channels.map((channel) => ({
    channel,
    destination: state!.destinations[channel]!,
    action:
      channel === "blog"
        ? "push"
        : channel === "wechat" && publish
          ? "publish"
          : "draft",
  }));
  const sendLabel = targets.length
    ? t("Send to {0} channel(s)", targets.length)
    : t("Send");
  const refresh =
    !!error ||
    state?.busy ||
    (state &&
      Object.keys(state.destinations).length < publishingChannels.length);
  const refreshButton = refresh && (
    <HintButton
      className="publish-refresh"
      disabled={!!pending}
      aria-label={t("Refresh")}
      title={t("Refresh")}
      onClick={() => void run({ ...address, method: "status" })}
    >
      <RefreshCw size={17} />
    </HintButton>
  );
  return (
    <Popover.Root
      onOpenChange={(open) => {
        if (open && !active.current) {
          setHistory(false);
          setChannels([]);
          setState(undefined);
          void run({ ...address, method: "status" });
        }
      }}
    >
      <Tooltip label={t("Publish")} side="bottom" hoverOnly>
        <Popover.Trigger className="publish-trigger" aria-label={t("Publish")}>
          <Send size={16} aria-hidden="true" />
        </Popover.Trigger>
      </Tooltip>
      <Popover.Portal>
        <Popover.Content
          align="end"
          sideOffset={5}
          collisionPadding={10}
          className="dropdown-menu publish-panel"
          aria-label={[
            t(history ? "Publishing history" : "Publish"),
            title,
          ].join(" · ")}
        >
          {history && (
            <div className="publish-heading">
              <HintButton
                aria-label={t("Choose channels")}
                title={t("Choose channels")}
                onClick={() => setHistory(false)}
              >
                <ArrowLeft size={18} />
              </HintButton>
              {t("Publishing history")}
            </div>
          )}
          {error && <p role="alert">{t(error)}</p>}
          {busy && (
            <p role="status">
              {t(pending === "status" ? "Loading…" : "Sending…")}
            </p>
          )}
          {state &&
            (history ? (
              <div>
                {!attempts.length && <p>{t("No publishing history yet.")}</p>}
                {attempts.map((item) => {
                  const retry =
                    item.status === "failed" &&
                    latestAttempt(attempts, item, item.version) === item &&
                    (item.channel !== "blog" ||
                      attempts.find(
                        (a) =>
                          a.channel === "blog" &&
                          a.destination === item.destination,
                      ) === item);
                  const started = new Date(item.started);
                  const name = t(names[item.channel]);
                  const action = t(actions[item.action]);
                  const resend = [
                    t("Resend"),
                    name,
                    action,
                    item.destination,
                    t("Resend uses the original version and channel."),
                  ].join(" · ");
                  return (
                    <div className="publish-entry publish-record" key={item.id}>
                      <details>
                        <summary
                          aria-label={[
                            name,
                            action,
                            t(statusLabel(item)),
                            started.toLocaleString(language),
                          ].join(" · ")}
                        >
                          <ChannelMark channel={item.channel} />
                          <span
                            className={
                              item.status === "failed"
                                ? "publish-error"
                                : undefined
                            }
                          >
                            {t(statusLabel(item))}
                          </span>
                          <time dateTime={started.toISOString()}>
                            {started.toDateString() === today
                              ? started.toLocaleTimeString(language, {
                                  hour: "2-digit",
                                  minute: "2-digit",
                                  hourCycle: "h23",
                                })
                              : started.toLocaleDateString(language, {
                                  month: "numeric",
                                  day: "numeric",
                                })}
                          </time>
                          <ChevronDown size={14} />
                        </summary>
                        <div className="publish-details">
                          <b>{name}</b> · {action}
                          <small>{item.destination}</small>
                          <small>
                            {started.toLocaleString(language)} ·{" "}
                            {item.version.slice(0, 8)}
                            {item.retryOf && " · " + t("Resend")}
                          </small>
                          {item.status === "submitted" && (
                            <small>{t(labels.submitted)}</small>
                          )}
                          {(item.issue || item.code != null) && (
                            <small
                              className={
                                item.status === "failed"
                                  ? "publish-error"
                                  : undefined
                              }
                            >
                              {item.issue && t(item.issue)}
                              {item.code != null && " (" + item.code + ")"}
                            </small>
                          )}
                          {item.remoteId && (
                            <small className="publish-id">
                              {item.post?.path ?? "ID"} · {item.remoteId}
                            </small>
                          )}
                        </div>
                      </details>
                      {retry && (
                        <HintButton
                          className="publish-retry"
                          aria-label={resend}
                          title={resend}
                          disabled={
                            busy ||
                            state.destinations[item.channel] !==
                              item.destination
                          }
                          onClick={() =>
                            void run({
                              ...address,
                              method: "retry",
                              id: item.id,
                            })
                          }
                        >
                          <RotateCw size={17} />
                        </HintButton>
                      )}
                    </div>
                  );
                })}
              </div>
            ) : (
              <>
                {state.issue && <p role="alert">{t(state.issue)}</p>}
                {publishingChannels.map((channel) => {
                  const destination = state.destinations[channel];
                  const last =
                    destination && state.version
                      ? latestAttempt(
                          attempts,
                          { channel, destination },
                          state.version,
                        )
                      : undefined;
                  const disabled =
                    busy || !state.version || !destination || !!last;
                  const name = t(names[channel]);
                  const target = destination || t("Not configured");
                  return (
                    <div key={channel} className="publish-entry">
                      <Tooltip label={target} side="left">
                        <label>
                          <input
                            type="checkbox"
                            aria-label={[name, target].join(" · ")}
                            disabled={disabled}
                            checked={channels.includes(channel)}
                            onChange={(event) =>
                              setChannels(
                                event.target.checked
                                  ? [...channels, channel]
                                  : channels.filter((c) => c !== channel),
                              )
                            }
                          />
                          <ChannelMark channel={channel} />
                          {channel === "wechat" ? t("WeChat") : name}
                        </label>
                      </Tooltip>
                      {last ? (
                        <button
                          className="publish-last"
                          aria-label={[
                            t("Publishing history"),
                            name,
                            t(statusLabel(last)),
                          ].join(" · ")}
                          onClick={() => setHistory(true)}
                        >
                          {t(statusLabel(last))}
                        </button>
                      ) : !destination ? (
                        <small>{t("Not configured")}</small>
                      ) : channel === "wechat" ? (
                        <span className="publish-action">
                          {t(publish ? "Public release" : "Draft")}{" "}
                          <ChevronDown size={14} />
                          <select
                            aria-label={t("WeChat action")}
                            disabled={disabled}
                            value={publish ? "publish" : "draft"}
                            onChange={(event) =>
                              setPublish(event.target.value === "publish")
                            }
                          >
                            <option value="draft">{t(actions.draft)}</option>
                            <option value="publish">
                              {t(actions.publish)}
                            </option>
                          </select>
                        </span>
                      ) : (
                        <Tooltip
                          label={t(
                            channel === "blog" ? actions.push : actions.draft,
                          )}
                        >
                          <small>
                            {t(channel === "blog" ? "Push" : "Draft")}
                          </small>
                        </Tooltip>
                      )}
                    </div>
                  );
                })}
                {!Object.keys(state.destinations).length && (
                  <small className="publish-notice">
                    {t("Edit channels.json on this Mac, then refresh.")}
                  </small>
                )}
                {channels.includes("wechat") && publish && (
                  <small role="alert" className="publish-notice">
                    {t("WeChat will submit this article for public release.")}
                  </small>
                )}
                <div className="publish-footer">
                  <HintButton
                    className="publish-history"
                    aria-label={t("Publishing history")}
                    title={t("Publishing history")}
                    onClick={() => setHistory(true)}
                  >
                    <History size={18} />
                  </HintButton>
                  <HintButton
                    disabled={busy}
                    aria-label={t("Channel settings")}
                    title={t("Channel settings")}
                    onClick={() =>
                      void run({ ...address, method: "configure" })
                    }
                  >
                    <SlidersHorizontal size={18} />
                  </HintButton>
                  {refreshButton}
                  <HintButton
                    className="publish-submit"
                    aria-label={sendLabel}
                    title={sendLabel}
                    disabled={busy || !targets.length || !state.version}
                    onClick={() =>
                      void run({
                        ...address,
                        method: "send",
                        targets,
                        version: state.version!,
                      })
                    }
                  >
                    {targets.length || null}
                    <Send size={16} aria-hidden="true" />
                  </HintButton>
                </div>
              </>
            ))}
          {(!state || history) && refreshButton}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
