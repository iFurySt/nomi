#import "update-driver.h"
#include <cassert>
#include <cmath>

// Exercise Sparkle's public callback contract without network/install or user data.
@interface FixtureItem : NSObject
@property(copy) NSString *displayVersionString;
@property(copy) NSString *versionString;
@property(getter=isInformationOnlyUpdate) BOOL informationOnlyUpdate;
@end
@implementation FixtureItem
@end
@interface FixtureState : NSObject
@property SPUUserUpdateStage stage;
@end
@implementation FixtureState
@end
static NSPanel *visiblePanel() {
  for (NSWindow *window in NSApp.windows)
    if (window.visible && [window isKindOfClass:NSPanel.class]) return (NSPanel *)window;
  return nil;
}

static NSButton *button(NSString *title) {
  for (NSView *view in visiblePanel().contentView.subviews)
    if ([view isKindOfClass:NSButton.class] && [((NSButton *)view).title isEqual:title])
      return (NSButton *)view;
  assert(false && "Missing update action");
  return nil;
}

int main() { @autoreleasepool {
  NSString *suite = [@"nomi.update-test." stringByAppendingString:NSUUID.UUID.UUIDString];
  NSUserDefaults *defaults = [[NSUserDefaults alloc] initWithSuiteName:suite];
  NomiUpdateDriver *(^start)(NSString *) = ^(NSString *version) {
    return [[NomiUpdateDriver alloc] initWithDefaults:defaults installedVersion:version];
  };
  NomiUpdateDriver *driver = start(@"0.1.0");
  assert([driver.phase isEqual:@"idle"] && ![driver install] && ![driver download]);
  FixtureItem *item = [FixtureItem new]; item.displayVersionString = @"0.2.0";
  SPUUpdater *updater = (SPUUpdater *)[NSObject new];
  [driver updater:updater didFindValidUpdate:(SUAppcastItem *)item];
  NomiUpdateDriver *reopened = start(@"0.1.0");
  assert([reopened.snapshot[@"knownVersion"] isEqual:@"0.2.0"] && ![reopened download]);
  NSError *timeout = [NSError errorWithDomain:NSURLErrorDomain code:NSURLErrorTimedOut userInfo:nil];
  [reopened showUpdaterError:[NSError errorWithDomain:@"Sparkle" code:1 userInfo:@{NSUnderlyingErrorKey:timeout}] acknowledgement:^{}];
  assert([reopened.failure containsString:@"超时"] && [start(@"0.1.0").snapshot[@"knownVersion"] isEqual:@"0.2.0"]);
  [reopened updaterDidNotFindUpdate:updater error:[NSError errorWithDomain:SUSparkleErrorDomain code:SUNoUpdateError userInfo:nil]];
  assert(!start(@"0.1.0").snapshot[@"knownVersion"]);
  [driver updater:updater didFindValidUpdate:(SUAppcastItem *)item];
  assert(!start(@"0.2.0").snapshot[@"knownVersion"]);
  [defaults removePersistentDomainForName:suite];
  FixtureState *state = [FixtureState new]; state.stage = SPUUserUpdateStageNotDownloaded;
  __block int installs = 0, cancels = 0, acknowledgements = 0;
  [driver showUpdateFoundWithAppcastItem:(SUAppcastItem *)item state:(SPUUserUpdateState *)state reply:^(SPUUserUpdateChoice choice) {
    assert(choice == SPUUserUpdateChoiceInstall); installs++;
  }];
  assert([driver.phase isEqual:@"available"] && [driver.nextVersion isEqual:@"0.2.0"]);
  assert(installs == 0 && [driver download] && installs == 1 && ![driver download]);
  [driver showDownloadInitiatedWithCancellation:^{ cancels++; }];
  assert(driver.snapshot[@"progress"] == nil);
  [driver showDownloadDidReceiveExpectedContentLength:1000];
  [driver showDownloadDidReceiveDataOfLength:123]; [driver showDownloadDidReceiveDataOfLength:297];
  assert(fabs([driver.snapshot[@"progress"] doubleValue] - .42) < .001);
  assert([driver cancel] && cancels == 1 && ![driver cancel]);
  [driver showDownloadInitiatedWithCancellation:^{ cancels++; }];
  [driver showDownloadDidReceiveExpectedContentLength:1]; [driver showDownloadDidReceiveDataOfLength:2];
  assert([driver.snapshot[@"progress"] doubleValue] == 1);
  [driver showDownloadDidStartExtractingUpdate]; assert(![driver cancel]);
  [driver showExtractionReceivedProgress:.6]; [driver showExtractionReceivedProgress:NAN];
  assert([driver.snapshot[@"progress"] doubleValue] == .6);
  [driver showReadyToInstallAndRelaunch:^(SPUUserUpdateChoice choice) { assert(choice == SPUUserUpdateChoiceInstall); installs++; }];
  assert([driver.phase isEqual:@"ready"] && installs == 1); // Host must flush documents before continuing.
  assert([driver install] && installs == 2 && ![driver install]);
  __block int resumed = 0;
  assert([driver updater:(SPUUpdater *)[NSObject new] shouldPostponeRelaunchForUpdate:(SUAppcastItem *)item untilInvokingBlock:^{ resumed++; }]);
  assert([driver.snapshot[@"pendingInstall"] boolValue] && resumed == 0);
  [driver resume]; [driver resume]; assert(resumed == 1);
  __block int retries = 0;
  [driver showInstallingUpdateWithApplicationTerminated:NO retryTerminatingApplication:^{ retries++; }];
  driver.terminationStarted = [NSDate dateWithTimeIntervalSinceNow:-9];
  assert([driver.snapshot[@"phase"] isEqual:@"ready"]);
  assert([driver install] && retries == 1);
  assert([driver.failure isEqual:@""]);
  [driver dismissUpdateInstallation]; assert(![driver.snapshot[@"pendingInstall"] boolValue]);
  NSError *failure = [NSError errorWithDomain:@"fixture" code:1 userInfo:@{NSLocalizedDescriptionKey:@"Download failed"}];
  [driver showUpdaterError:failure acknowledgement:^{ acknowledgements++; }]; [driver dismissUpdateInstallation];
  assert([driver.phase isEqual:@"error"] && [driver.failure isEqual:@"Download failed"]);
  for (NSNumber *reason in @[@(SPUNoUpdateFoundReasonOnLatestVersion), @(SPUNoUpdateFoundReasonSystemIsTooOld)]) {
    NSError *error = [NSError errorWithDomain:@"fixture" code:1 userInfo:@{SPUNoUpdateFoundReasonKey:reason}];
    [driver showUpdateNotFoundWithError:error acknowledgement:^{ acknowledgements++; }];
    assert([driver.phase isEqual:[reason integerValue] == SPUNoUpdateFoundReasonOnLatestVersion ? @"up-to-date" : @"error"]);
  }
  assert(acknowledgements == 3);
  item.informationOnlyUpdate = YES;
  [driver showUpdateFoundWithAppcastItem:(SUAppcastItem *)item state:(SPUUserUpdateState *)state reply:^(SPUUserUpdateChoice choice) { assert(choice == SPUUserUpdateChoiceDismiss); }];
  assert([driver.phase isEqual:@"error"] && ![driver download]);
  item.informationOnlyUpdate = NO; state.stage = SPUUserUpdateStageInstalling;
  [driver showUpdateFoundWithAppcastItem:(SUAppcastItem *)item state:(SPUUserUpdateState *)state reply:^(SPUUserUpdateChoice choice) { installs++; }];
  assert([driver.phase isEqual:@"ready"] && ![driver download] && installs == 2);
  // Test actual AppKit controls using an isolated preference suite and synthetic offers.
  [NSApplication sharedApplication];
  [NSApp setActivationPolicy:NSApplicationActivationPolicyAccessory];
  driver = start(@"0.1.0");
  [driver presentInChinese:NO];
  [driver showUserInitiatedUpdateCheckWithCancellation:^{ cancels++; }];
  assert([visiblePanel().title isEqual:@"Software Update"]);
  [button(@"Cancel") performClick:nil];
  assert(!visiblePanel() && cancels == 2);
  state.stage = SPUUserUpdateStageNotDownloaded;
  for (NSNumber *action in @[@(SPUUserUpdateChoiceDismiss), @(SPUUserUpdateChoiceSkip), @(SPUUserUpdateChoiceInstall)]) {
    [driver presentInChinese:NO];
    [driver updater:updater didFindValidUpdate:(SUAppcastItem *)item];
    __block int replies = 0;
    [driver showUpdateFoundWithAppcastItem:(SUAppcastItem *)item state:(SPUUserUpdateState *)state reply:^(SPUUserUpdateChoice choice) {
      assert(choice == action.integerValue);
      replies++;
    }];
    NSPanel *panel = visiblePanel();
    assert(panel && [driver.snapshot[@"presenting"] boolValue]);
    [driver presentInChinese:NO];
    assert(panel == visiblePanel());
    if (action.integerValue == SPUUserUpdateChoiceDismiss) {
      [button(@"Automatically download and install updates in the future") performClick:nil];
      assert(start(@"0.1.0").automaticInstall);
      [button(@"Remind Me Later") performClick:nil];
      assert(!visiblePanel() && driver.snapshot[@"knownVersion"]);
    } else if (action.integerValue == SPUUserUpdateChoiceSkip) {
      [button(@"Skip This Version") performClick:nil];
      assert(!visiblePanel() && !start(@"0.1.0").snapshot[@"knownVersion"]);
    } else {
      [button(@"Install Update") performClick:nil];
      [driver showDownloadInitiatedWithCancellation:^{ cancels++; }];
      [driver showDownloadDidReceiveExpectedContentLength:1000];
      [driver showDownloadDidReceiveDataOfLength:420];
      assert([driver.snapshot[@"installRequested"] boolValue]);
      assert([visiblePanel().title isEqual:@"Updating Nomi"]);
      NSProgressIndicator *bar = nil;
      for (NSView *view in visiblePanel().contentView.subviews)
        if ([view isKindOfClass:NSProgressIndicator.class]) bar = (NSProgressIndicator *)view;
      assert(bar && !bar.indeterminate && fabs(bar.doubleValue - .42) < .001);
      [button(@"Cancel") performClick:nil];
      assert(!visiblePanel() && ![driver.snapshot[@"installRequested"] boolValue] && cancels == 3);
    }
    assert(replies == 1);
  }
  [defaults removePersistentDomainForName:suite];
  puts("Sparkle driver callbacks: PASS (progress, cancellation, one-shot replies, ready gate, retry, errors)");
} }
