#import "update-driver.h"
#import "update-window.h"
#include <cmath>

NSString *const NomiAutomaticChecksKey = @"NomiAutomaticUpdateChecks";
NSString *const NomiAutomaticInstallKey = @"NomiAutomaticUpdateInstall";

static NSString *const KnownUpdateKey = @"NomiKnownUpdate";

@implementation NomiUpdateDriver {
  NSUserDefaults *_defaults;
  NSString *_installedVersion;
  NSString *_knownVersion;
  NomiUpdateWindow *_window;
  BOOL _chinese;
  BOOL _installRequested;
}
@synthesize installedVersion = _installedVersion;

- (BOOL)automaticInstall {
  return [_defaults boolForKey:NomiAutomaticChecksKey] && [_defaults boolForKey:NomiAutomaticInstallKey];
}
- (void)setAutomaticInstall:(BOOL)enabled {
  if (enabled) [_defaults setBool:YES forKey:NomiAutomaticChecksKey];
  [_defaults setBool:enabled forKey:NomiAutomaticInstallKey];
}
- (void)presentInChinese:(BOOL)chinese {
  _chinese = chinese;
  if (!_window) _window = [[NomiUpdateWindow alloc] initWithDriver:self chinese:chinese];
  [_window show];
}
- (void)closeWindow {
  [_window close];
  _window = nil;
}
- (void)finishWindow {
  if (!_window) return;
  [self closeWindow];
  BOOL latest = [self.phase isEqual:@"up-to-date"];
  NSAlert *alert = [NSAlert new];
  alert.alertStyle = NSAlertStyleInformational;
  alert.icon = NSApp.applicationIconImage;
  alert.messageText = latest ? (_chinese ? @"已是最新版本" : @"You’re up to date!") :
    (_chinese ? @"更新未完成" : @"Update incomplete");
  alert.informativeText = latest ? [NSString stringWithFormat:
    (_chinese ? @"Nomi %@ 已是最新版本。" : @"Nomi %@ is currently the newest version available."), _installedVersion] : self.failure;
  [alert addButtonWithTitle:_chinese ? @"好" : @"OK"];
  dispatch_async(dispatch_get_main_queue(), ^{ [alert runModal]; });
}
- (void)decline:(SPUUserUpdateChoice)choice {
  if (!self.choice || choice == SPUUserUpdateChoiceInstall) return;
  void (^reply)(SPUUserUpdateChoice) = self.choice;
  [self resetReplies];
  [self closeWindow];
  if (choice == SPUUserUpdateChoiceSkip) [self clearKnownUpdate];
  self.phase = @"idle";
  reply(choice);
}
- (void)acceptOffer {
  if (!self.choice) return;
  _installRequested = YES;
  if ([self.phase isEqual:@"ready"]) [self closeWindow];
  else [self download];
}

- (instancetype)init {
  return [self initWithDefaults:NSUserDefaults.standardUserDefaults
              installedVersion:[NSBundle.mainBundle objectForInfoDictionaryKey:@"CFBundleVersion"]];
}
- (instancetype)initWithDefaults:(NSUserDefaults *)defaults installedVersion:(NSString *)version {
  if ((self = [super init])) {
    _defaults = defaults; _installedVersion = [version copy];
    NSDictionary *cached = [defaults dictionaryForKey:KnownUpdateKey];
    if ([version isEqual:cached[@"installed"]] && [cached[@"version"] isKindOfClass:NSString.class])
      _knownVersion = [cached[@"version"] copy];
    else if (cached) [defaults removeObjectForKey:KnownUpdateKey];
    self.phase = @"idle"; self.nextVersion = @""; self.failure = @"";
  }
  return self;
}
- (void)resetReplies { self.choice = nil; self.cancellation = nil; self.retryTermination = nil; self.terminationStarted = nil; _installRequested = NO; }
- (BOOL)download {
  if (![self.phase isEqual:@"available"] || !self.choice) return NO;
  void (^reply)(SPUUserUpdateChoice) = self.choice; self.choice = nil;
  self.phase = @"downloading"; self.receivedBytes = 0; self.expectedBytes = 0;
  [_window refresh];
  reply(SPUUserUpdateChoiceInstall); return YES;
}
- (BOOL)install {
  if (![self.phase isEqual:@"ready"] || !self.choice) return NO;
  void (^reply)(SPUUserUpdateChoice) = self.choice; self.choice = nil;
  [self closeWindow]; _installRequested = NO;
  self.phase = @"installing"; self.failure = @""; self.terminationStarted = [NSDate date];
  reply(SPUUserUpdateChoiceInstall); return YES;
}
- (BOOL)cancel {
  if (!self.cancellation) {
    if (_window && !self.choice && ![self.phase isEqual:@"downloading"]) [self closeWindow];
    return NO;
  }
  [self closeWindow];
  void (^cancel)(void) = self.cancellation; [self resetReplies]; self.phase = @"idle";
  cancel(); return YES;
}
- (void)resume {
  void (^handler)(void) = self.installHandler; self.installHandler = nil;
  if (handler) handler();
}
- (NSDictionary *)snapshot {
  // Electron may veto quitting when a last-minute document save fails.
  if ([self.phase isEqual:@"installing"] && self.retryTermination && !self.installHandler &&
      self.terminationStarted && -self.terminationStarted.timeIntervalSinceNow > 8) {
    self.phase = @"ready"; self.failure = @"应用尚未退出。请确认文稿已保存后重试。";
    void (^retry)(void) = self.retryTermination;
    self.choice = ^(SPUUserUpdateChoice choice) { if (choice == SPUUserUpdateChoiceInstall) retry(); };
  }
  [_window refresh];
  NSMutableDictionary *result = [@{@"phase": self.phase, @"nextVersion": self.nextVersion,
    @"presenting": @(_window != nil), @"installRequested": @(_installRequested),
    @"error": self.failure, @"cancellable": @(self.cancellation != nil),
    @"pendingInstall": @(self.installHandler != nil)} mutableCopy];
  if (_knownVersion.length) result[@"knownVersion"] = _knownVersion;
  if ([self.phase isEqual:@"downloading"] && self.expectedBytes > 0)
    result[@"progress"] = @(fmin(1., (double)self.receivedBytes / self.expectedBytes));
  else if ([self.phase isEqual:@"extracting"])
    result[@"progress"] = @(fmax(0., fmin(1., self.extractionProgress)));
  return result;
}
- (void)showUpdatePermissionRequest:(SPUUpdatePermissionRequest *)request reply:(void (^)(SUUpdatePermissionResponse *))reply {
  NSAlert *alert = [NSAlert new]; alert.messageText = @"自动检查 Nomi 更新？";
  [alert addButtonWithTitle:@"允许"]; [alert addButtonWithTitle:@"暂不"];
  reply([[SUUpdatePermissionResponse alloc] initWithAutomaticUpdateChecks:[alert runModal] == NSAlertFirstButtonReturn sendSystemProfile:NO]);
}
- (void)showUserInitiatedUpdateCheckWithCancellation:(void (^)(void))cancellation {
  [self resetReplies]; self.failure = @""; self.nextVersion = @"";
  self.phase = @"checking"; self.cancellation = cancellation;
  [_window refresh];
}
- (void)updater:(SPUUpdater *)updater didFindValidUpdate:(SUAppcastItem *)item {
  if (item.informationOnlyUpdate) {
    [self clearKnownUpdate]; return;
  }
  NSString *version = item.displayVersionString ?: item.versionString;
  if (version.length && _installedVersion.length) {
    _knownVersion = [version copy];
    [_defaults setObject:@{@"version":version, @"installed":_installedVersion} forKey:KnownUpdateKey];
  }
}
- (void)clearKnownUpdate {
  _knownVersion = nil; [_defaults removeObjectForKey:KnownUpdateKey];
}
- (void)updaterDidNotFindUpdate:(SPUUpdater *)updater error:(NSError *)error {
  [self clearKnownUpdate];
}
- (void)showUpdateFoundWithAppcastItem:(SUAppcastItem *)item state:(SPUUserUpdateState *)state reply:(void (^)(SPUUserUpdateChoice))reply {
  [self resetReplies]; self.failure = @""; self.nextVersion = item.displayVersionString ?: item.versionString;
  if (item.informationOnlyUpdate) {
    self.phase = @"error"; self.failure = @"此版本需从 Nomi GitHub 发布页面手动安装。";
    [self finishWindow]; reply(SPUUserUpdateChoiceDismiss); return;
  }
  self.choice = reply;
  self.phase = state.stage == SPUUserUpdateStageInstalling ? @"ready" : @"available";
  [_window refresh];
}
- (void)showUpdateReleaseNotesWithDownloadData:(SPUDownloadData *)data {}
- (void)showUpdateReleaseNotesFailedToDownloadWithError:(NSError *)error {}
- (void)showUpdateNotFoundWithError:(NSError *)error acknowledgement:(void (^)(void))acknowledgement {
  [self resetReplies];
  NSInteger reason = [error.userInfo[SPUNoUpdateFoundReasonKey] integerValue];
  BOOL latest = reason == SPUNoUpdateFoundReasonOnLatestVersion || reason == SPUNoUpdateFoundReasonOnNewerThanLatestVersion;
  self.phase = latest ? @"up-to-date" : @"error";
  self.failure = latest ? @"" : error.localizedDescription;
  [self finishWindow]; acknowledgement();
}
- (void)showUpdaterError:(NSError *)error acknowledgement:(void (^)(void))acknowledgement {
  [self resetReplies]; self.phase = @"error"; self.failure = error.localizedDescription;
  for (NSError *cause = error; cause; cause = cause.userInfo[NSUnderlyingErrorKey]) {
    if (![cause.domain isEqual:NSURLErrorDomain]) continue;
    if (cause.code == NSURLErrorTimedOut) self.failure = _window && !_chinese ? @"The update request timed out. Please try again." : @"更新请求超时，请重试。";
    if (cause.code == NSURLErrorNotConnectedToInternet || cause.code == NSURLErrorNetworkConnectionLost)
      self.failure = _window && !_chinese ? @"Network connection lost. Please reconnect and try again." : @"网络连接中断，请在联网后重试。";
    break;
  }
  [self finishWindow]; acknowledgement();
}
- (void)showDownloadInitiatedWithCancellation:(void (^)(void))cancellation {
  self.phase = @"downloading"; self.receivedBytes = 0; self.expectedBytes = 0; self.cancellation = cancellation;
}
- (void)showDownloadDidReceiveExpectedContentLength:(uint64_t)length { self.expectedBytes = length; }
- (void)showDownloadDidReceiveDataOfLength:(uint64_t)length { self.receivedBytes += length; }
- (void)showDownloadDidStartExtractingUpdate {
  self.cancellation = nil; self.phase = @"extracting"; self.extractionProgress = 0;
}
- (void)showExtractionReceivedProgress:(double)progress { if (std::isfinite(progress)) self.extractionProgress = progress; }
- (void)showReadyToInstallAndRelaunch:(void (^)(SPUUserUpdateChoice))reply {
  [self closeWindow];
  self.phase = @"ready"; self.choice = reply; self.cancellation = nil;
}
- (void)showInstallingUpdateWithApplicationTerminated:(BOOL)terminated retryTerminatingApplication:(void (^)(void))retry {
  self.phase = @"installing";
  if (terminated) self.retryTermination = nil; else self.retryTermination = retry; self.terminationStarted = [NSDate date];
}
- (void)showUpdateInstalledAndRelaunched:(BOOL)relaunched acknowledgement:(void (^)(void))acknowledgement { acknowledgement(); }
- (void)dismissUpdateInstallation {
  // A manual check may be queued behind a silent feed fetch. Keep its
  // progress window until the host can start the foreground session.
  if (![self.phase isEqual:@"idle"] && ![self.phase isEqual:@"up-to-date"] && ![self.phase isEqual:@"error"])
    [self closeWindow];
  [self resetReplies]; self.installHandler = nil;
  if (![self.phase isEqual:@"error"] && ![self.phase isEqual:@"up-to-date"]) self.phase = @"idle";
}
- (BOOL)updater:(SPUUpdater *)updater shouldPostponeRelaunchForUpdate:(SUAppcastItem *)item untilInvokingBlock:(void (^)(void))handler {
  self.installHandler = handler; return YES;
}
@end
