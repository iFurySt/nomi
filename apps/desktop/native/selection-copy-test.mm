// Run via scripts/check-translation.mjs. Only touches a unique test pasteboard.
#include "selection-ax.h"
#include <cassert>

static NSPasteboardItem *item(NSString *text, uint8_t version, uint8_t line) {
  NSPasteboardItem *result = [NSPasteboardItem new];
  [result setString:text forType:NSPasteboardTypeString];
  const uint8_t extra[] = {version, 0, 0, 0, line};
  // The UTI AppKit maps the legacy "sublime-text-extra" pasteboard name to.
  [result setData:[NSData dataWithBytes:extra length:sizeof(extra)]
          forType:@"dyn.ah62d4rv4gu81g7pcrvy043mrsvw1u7brqz6hk6xb"];
  return result;
}

using namespace selection;

static void testAX() {
  auto field = ^FieldResult(Profile app, NSDictionary *attributes, NSDictionary *lookups) {
    return readField(app, 20, ^id(CFStringRef key, AXError *error) {
      id value = attributes[(__bridge NSString *)key];
      if (error) *error = value ? kAXErrorSuccess : kAXErrorAttributeUnsupported;
      return value;
    }, ^NSString *(CFStringRef key, id range) {
      assert(range);
      return lookups[(__bridge NSString *)key];
    });
  };
  auto span = ^id(CFIndex length) {
    CFRange r = CFRangeMake(4, length);
    return CFBridgingRelease(AXValueCreate(kAXValueTypeCFRange, &r));
  };
  auto secure = field(Profile::standard, @{@"AXSubrole": @"AXSecureTextField",
                                          @"AXSelectedText": @"secret"}, @{});
  assert(!secure.text.length && !secure.allowCopy);
  assert([field(Profile::axOnly, @{@"AXSelectedText": @"direct"}, @{}).text isEqual:@"direct"]);
  NSDictionary *markers = @{@"AXSelectedText": @"", @"AXSelectedTextMarkerRange": @"marker"};
  assert([field(Profile::safari, markers, @{@"AXStringForTextMarkerRange": @"web"}).text isEqual:@"web"]);
  NSDictionary *range = @{@"AXSelectedText": @"", @"AXSelectedTextRange": span(4), @"AXRole": @"AXTextArea"};
  assert([field(Profile::standard, range, @{@"AXStringForRange": @"word"}).text isEqual:@"word"]);
  assert([field(Profile::axOnly, @{@"AXSelectedTextRanges": @[span(4)]},
                @{@"AXAttributedStringForRange": @"rich"}).text isEqual:@"rich"]);
  assert(field(Profile::standard, @{@"AXSelectedTextRange": span(21)}, @{}).tooLong);
  auto caret = field(Profile::standard, @{@"AXSelectedTextRange": span(0), @"AXRole": @"AXTextArea"}, @{});
  assert(!caret.allowCopy && !caret.text.length);
  NSDictionary *window = @{@"AXRole": @"AXWindow", @"AXSubrole": @"AXStandardWindow"};
  assert(field(Profile::sublime, window, @{}).allowCopy);
  assert(!field(Profile::sublime, range, @{}).allowCopy);
  assert(!field(Profile::idea, window, @{}).allowCopy);
  assert(field(Profile::idea, range, @{}).allowCopy);
  assert(!field(Profile::axOnly, window, @{}).allowCopy);
  assert(canCopy(Profile::xcode, @"AXTextArea", nil, kAXErrorFailure, kAXErrorFailure, false));
  assert(!canCopy(Profile::standard, @"AXTextArea", nil, kAXErrorCannotComplete, kAXErrorSuccess, true));
  assert(!canCopy(Profile::standard, @"AXButton", nil, kAXErrorSuccess, kAXErrorSuccess, false));
  assert(isCopyCommand(@"copy:", nil, nil, nil));
  assert(isCopyCommand(nil, @"c", @0, @"复制"));
  assert(!isCopyCommand(nil, @"C", @0, @"Copy Link"));
  assert(!isCopyCommand(nil, @"C", @1, @"Copy"));
  assert(!isCopyCommand(nil, @"X", @0, @"Copy"));
}

static void testApps(NSPasteboard *board) {
  NSArray *apps = @[
    @"com.google.Chrome", @"com.microsoft.edgemac", @"com.apple.Safari",
    @"app.zen-browser.zen", @"org.mozilla.firefox", @"com.openai.chat", @"com.tencent.xinWeChat",
    @"com.googlecode.iterm2", @"dev.warp.Warp-Stable", @"dev.warp.Warp-Preview",
    @"com.apple.iWork.Pages", @"com.apple.iWork.Keynote", @"com.apple.iWork.Numbers",
    @"com.apple.freeform", @"com.microsoft.Word", @"com.microsoft.Powerpoint",
    @"com.apple.iBooksX", @"com.foxitsoftware.FoxitReaderLite", @"com.foxit-software.Foxit.PDF.Reader",
    @"com.foxit-software.Foxit.PDF.Editor", @"com.readdle.PDFExpert-Mac", @"org.zotero.zotero",
    @"com.microsoft.VSCode", @"com.jetbrains.intellij.ce", @"com.apple.dt.Xcode"
  ];
  auto focused = ^BOOL { return YES; };
  auto copy = ^BOOL {
    [board clearContents];
    return [board setString:@"selected" forType:NSPasteboardTypeString];
  };
  for (NSString *bundle in apps) {
    assert(canCopy(profile(bundle), @"AXTextArea", nil, kAXErrorNoValue, kAXErrorAttributeUnsupported, true));
    assert([readCopy(board, bundle, true, focused, copy) isEqual:@"selected"]);
    assert(!board.pasteboardItems.count);
  }
  for (NSString *other in @[@"com.apple.ScreenContinuity", @"com.catchingnow.andfiles.fusionhost",
      @"com.catchingnow.andfiles.phonescreenhost", @"com.electron.lark.helper",
      @"com.ifuryst.nomi", @"com.google.Chrome.fake"]) {
    assert(!readCopy(board, other, true, focused, ^BOOL { abort(); }));
  }
  assert(!readCopy(board, @"com.apple.Safari", true, ^BOOL { return NO; }, ^BOOL { abort(); }));
  assert(!readCopy(board, @"com.microsoft.VSCode", false, focused, copy));
  assert(!readCopy(board, @"com.jetbrains.intellij.ce", false, focused, ^BOOL { abort(); }));
  assert(!readCopy(board, @"com.apple.Safari", true, focused, ^BOOL {
    [board declareTypes:@[NSPasteboardTypeString, NSPasteboardTypeFileURL] owner:nil];
    [board setString:@"file:///fixture" forType:NSPasteboardTypeFileURL];
    return [board setString:@"fixture" forType:NSPasteboardTypeString];
  }));
  assert(!board.pasteboardItems.count);
  assert(!readCopy(board, @"com.google.Chrome", false, focused, ^BOOL {
    [board declareTypes:@[NSPasteboardTypeString, @"org.nspasteboard.ConcealedType"] owner:nil];
    [board setString:@"" forType:@"org.nspasteboard.ConcealedType"];
    return [board setString:@"private" forType:NSPasteboardTypeString];
  }));
  assert([[board stringForType:NSPasteboardTypeString] isEqual:@"private"]);
  [board clearContents];
  auto editor = ^NSString *(NSString *json) {
    return readCopy(board, @"com.microsoft.VSCode", false, focused, ^BOOL {
      [board declareTypes:@[NSPasteboardTypeString, @"vscode-editor-data"] owner:nil];
      [board setString:json forType:@"vscode-editor-data"];
      return [board setString:@"word" forType:NSPasteboardTypeString];
    });
  };
  assert(!editor(@"{\"isFromEmptySelection\":true}"));
  assert(!editor(@"invalid"));
  assert([editor(@"{\"isFromEmptySelection\":false}") isEqual:@"word"]);
  assert([excerpt(@"“Selected”\nExcerpt From A Book\nThis material may be protected by copyright.")
      isEqual:@"Selected"]);
  assert([excerpt(@"“正文”\n摘录来自 示例\n此内容可能受版权保护。") isEqual:@"正文"]);
  assert([excerpt(@"“正文”\n摘錄自 示例\n此材料受版權保護。") isEqual:@"正文"]);
  assert([excerpt(@"“正文”\n摘录来自 示例") isEqual:@"“正文”\n摘录来自 示例"]);
  assert(!readCopy(board, @"com.microsoft.Word", true, focused, ^BOOL {
    [board declareTypes:@[NSPasteboardTypeString, @"org.nspasteboard.source"] owner:nil];
    [board setString:@"other.app" forType:@"org.nspasteboard.source"];
    return [board setString:@"external" forType:NSPasteboardTypeString];
  }));
  assert([[board stringForType:NSPasteboardTypeString] isEqual:@"external"]);
  [board clearContents];
}

int main() {
  @autoreleasepool {
    NSPasteboard *board = [NSPasteboard pasteboardWithUniqueName];
    auto focused = ^BOOL { return YES; };
    testAX();
    testApps(board);
    auto copy = ^BOOL(NSString *text, uint8_t version, uint8_t line) {
      [board clearContents];
      return [board writeObjects:@[item(text, version, line)]];
    };
    auto read = ^NSString *(uint8_t version, uint8_t line) {
      return selection::readCopy(board, @"com.sublimetext.4", false, focused, ^BOOL { return copy(@"ai eval 中文\n", version, line); });
    };
    assert([read(3, 0) isEqual:@"ai eval 中文\n"]);
    assert(!board.pasteboardItems.count);

    NSPasteboardItem *old = item(@"old", 3, 0);
    [old setString:@"<b>old</b>" forType:NSPasteboardTypeHTML];
    [board clearContents];
    [board writeObjects:@[old, item(@"second", 3, 1)]];
    assert(!read(3, 1)); // Empty selection copied the line.
    assert(!read(4, 0)); // Unknown format.
    assert(!selection::readCopy(board, @"com.sublimetext.4", false, focused, ^BOOL { return YES; })); // No new copy.
    assert(!selection::readCopy(board, @"com.sublimetext.4", false, focused, ^BOOL { return NO; })); // Focus lost.
    assert([read(3, 0) isEqual:@"ai eval 中文\n"]);
    assert(board.pasteboardItems.count == 2);
    assert([[board.pasteboardItems[0] stringForType:NSPasteboardTypeHTML] isEqual:@"<b>old</b>"]);
    assert([[board.pasteboardItems[1] stringForType:NSPasteboardTypeString] isEqual:@"second"]);

    assert(!selection::readCopy(board, @"com.sublimetext.4", false, focused, ^BOOL {
      copy(@"first", 3, 0);
      return copy(@"newer", 3, 0);
    }));
    assert([[board stringForType:NSPasteboardTypeString] isEqual:@"newer"]);
    assert(!selection::readCopy(board, @"com.sublimetext.4", false, focused, ^BOOL {
      [board clearContents];
      return [board setString:@"unrelated" forType:NSPasteboardTypeString];
    }));
    assert([[board stringForType:NSPasteboardTypeString] isEqual:@"unrelated"]);

    [board clearContents];
    [board setString:@"" forType:@"org.nspasteboard.ConcealedType"];
    assert(!selection::readCopy(board, @"com.sublimetext.4", false, focused, ^BOOL { abort(); }));
    [board releaseGlobally];
    puts("AX selection and 26 app copy profiles PASS");
  }
}
