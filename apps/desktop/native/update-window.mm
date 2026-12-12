#import "update-window.h"
#import "update-driver.h"

@implementation NomiUpdateWindow {
  __weak NomiUpdateDriver *_driver;
  BOOL _chinese;
  NSPanel *_panel;
  NSProgressIndicator *_bar;
  NSTextField *_title;
  NSTextField *_bytes;
  NSButton *_cancel;
  NSButton *_automatic;
  BOOL _offer;
}

- (instancetype)initWithDriver:(NomiUpdateDriver *)driver chinese:(BOOL)chinese {
  if ((self = [super init])) {
    _driver = driver;
    _chinese = chinese;
  }
  return self;
}

- (NSString *)text:(NSString *)english zh:(NSString *)chinese {
  return _chinese ? chinese : english;
}

- (void)close {
  _panel.delegate = nil;
  [_panel close];
  _panel = nil;
}

- (BOOL)windowShouldClose:(NSWindow *)sender {
  [self later:nil];
  return NO;
}

- (void)later:(id)sender { [_driver decline:SPUUserUpdateChoiceDismiss]; }
- (void)skip:(id)sender { [_driver decline:SPUUserUpdateChoiceSkip]; }
- (void)cancel:(id)sender { [_driver cancel]; }
- (void)install:(id)sender { [_driver acceptOffer]; }
- (void)toggle:(NSButton *)sender {
  [_driver setAutomaticInstall:sender.state == NSControlStateValueOn];
}

- (NSButton *)button:(NSString *)label action:(SEL)action x:(CGFloat)x width:(CGFloat)width {
  NSButton *button = [NSButton buttonWithTitle:label target:self action:action];
  button.controlSize = NSControlSizeLarge;
#if __MAC_OS_X_VERSION_MAX_ALLOWED >= 260000
  if (@available(macOS 26.0, *)) button.borderShape = NSControlBorderShapeCapsule;
#endif
  button.frame = NSMakeRect(x, 20, width, 28);
  [_panel.contentView addSubview:button];
  return button;
}

- (void)buildPanel:(BOOL)offer {
  [self close];
  _offer = offer;
  NSWindowStyleMask style = NSWindowStyleMaskTitled | NSWindowStyleMaskMiniaturizable;
  if (offer) style |= NSWindowStyleMaskClosable | NSWindowStyleMaskFullSizeContentView;
  _panel = [[NSPanel alloc] initWithContentRect:NSMakeRect(0, 0, offer ? 560 : 400, offer ? 178 : 114)
                                       styleMask:style backing:NSBackingStoreBuffered defer:NO];
  _panel.delegate = self;
  _panel.releasedWhenClosed = NO;
  _panel.hidesOnDeactivate = NO;
  _panel.titlebarAppearsTransparent = offer;
  _panel.titleVisibility = offer ? NSWindowTitleHidden : NSWindowTitleVisible;
  NSView *view = _panel.contentView;
  NSImageView *icon = [NSImageView imageViewWithImage:NSApp.applicationIconImage];
  icon.frame = NSMakeRect(20, offer ? 82 : 46, 64, 64);
  [view addSubview:icon];
  _title = [NSTextField labelWithString:@""];
  _title.font = [NSFont boldSystemFontOfSize:13];
  _title.frame = NSMakeRect(90, offer ? 120 : 82, offer ? 450 : 290, 20);
  [view addSubview:_title];
  if (offer) {
    BOOL ready = [_driver.phase isEqual:@"ready"];
    _title.stringValue = [self text:@"A new version of Nomi is available!" zh:@"Nomi 有新版本可用！"];
    NSString *version = [NSBundle.mainBundle objectForInfoDictionaryKey:@"CFBundleShortVersionString"] ?: _driver.installedVersion;
    NSString *format = ready
      ? [self text:@"Nomi %@ is ready to install. You have version %@." zh:@"Nomi %@ 已下载，当前版本为 %@。"]
      : [self text:@"Nomi %@ is now available—you have %@. Would you like to download it now?" zh:@"Nomi %@ 已发布，当前版本为 %@。要立即下载吗？"];
    NSTextField *detail = [NSTextField wrappingLabelWithString:[NSString stringWithFormat:format, _driver.nextVersion, version]];
    detail.font = [NSFont systemFontOfSize:12];
    detail.frame = NSMakeRect(90, 79, 450, 38);
    [view addSubview:detail];
    _automatic = [NSButton checkboxWithTitle:[self text:@"Automatically download and install updates in the future"
                                                  zh:@"今后自动下载并安装更新"] target:self action:@selector(toggle:)];
    _automatic.font = [NSFont systemFontOfSize:12];
    _automatic.frame = NSMakeRect(20, 52, 524, 22);
    [view addSubview:_automatic];
    [self button:[self text:@"Skip This Version" zh:@"跳过此版本"] action:@selector(skip:) x:20 width:133];
    NSButton *later = [self button:[self text:@"Remind Me Later" zh:@"稍后提醒我"] action:@selector(later:) x:268 width:130];
    NSButton *install = [self button:[self text:@"Install Update" zh:@"安装更新"] action:@selector(install:) x:410 width:130];
    later.keyEquivalent = @"\e";
    install.keyEquivalent = @"\r";
    _panel.defaultButtonCell = install.cell;
  } else {
    _bar = nil;
    _bytes = [NSTextField labelWithString:@""];
    _bytes.frame = NSMakeRect(90, 24, 182, 18);
    [view addSubview:_bytes];
    _cancel = [self button:[self text:@"Cancel" zh:@"取消"] action:@selector(cancel:) x:280 width:100];
    _cancel.keyEquivalent = @"\e";
  }
  [_panel center];
}

- (void)show {
  [self refresh];
  if (_panel.miniaturized) [_panel deminiaturize:nil];
  [_panel makeKeyAndOrderFront:nil];
}

- (void)refresh {
  NSString *phase = _driver.phase;
  BOOL offer = [phase isEqual:@"available"] || [phase isEqual:@"ready"];
  if (!_panel || _offer != offer) {
    [self buildPanel:offer];
    [_panel makeKeyAndOrderFront:nil];
  }
  if (offer) {
    _automatic.state = _driver.automaticInstall ? NSControlStateValueOn : NSControlStateValueOff;
    return;
  }
  BOOL downloading = [phase isEqual:@"downloading"];
  BOOL extracting = [phase isEqual:@"extracting"];
  BOOL checking = !downloading && !extracting && ![phase isEqual:@"installing"];
  _panel.title = checking ? [self text:@"Software Update" zh:@"软件更新"] : [self text:@"Updating Nomi" zh:@"正在更新 Nomi"];
  _title.stringValue = checking ? [self text:@"Checking for updates…" zh:@"正在检查更新…"] :
    downloading ? [self text:@"Downloading update…" zh:@"正在下载更新…"] : [self text:@"Preparing update…" zh:@"正在准备更新…"];
  _cancel.hidden = !(checking || downloading);
  _cancel.enabled = _driver.cancellation != nil || checking;
  BOOL known = downloading && _driver.expectedBytes > 0;
  BOOL indeterminate = !known && !extracting;
  // Give the determinate bar its own layer so an in-flight AppKit animation
  // cannot mask the first byte count when the response headers arrive.
  if (!_bar || indeterminate != _bar.indeterminate) {
    [_bar stopAnimation:nil];
    [_bar removeFromSuperview];
    _bar = [[NSProgressIndicator alloc] initWithFrame:NSMakeRect(92, 56, 288, 20)];
    _bar.indeterminate = indeterminate;
    _bar.maxValue = 1;
    [_panel.contentView addSubview:_bar];
    if (indeterminate) [_bar startAnimation:nil];
  }
  if (!indeterminate)
    _bar.doubleValue = known ? (double)_driver.receivedBytes / _driver.expectedBytes : _driver.extractionProgress;
  _bytes.stringValue = known ? [NSString stringWithFormat:[self text:@"%@ of %@" zh:@"%@ / %@"],
    [NSByteCountFormatter stringFromByteCount:_driver.receivedBytes countStyle:NSByteCountFormatterCountStyleFile],
    [NSByteCountFormatter stringFromByteCount:_driver.expectedBytes countStyle:NSByteCountFormatterCountStyleFile]] : @"";
}
@end
