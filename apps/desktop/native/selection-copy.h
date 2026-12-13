#pragma once
#import <Cocoa/Cocoa.h>
#import <ApplicationServices/ApplicationServices.h>

namespace selection {
enum class Profile { axOnly, standard, safari, sublime, vsCode, idea, books, xcode };

inline Profile profile(NSString *bundle) {
  if (!bundle) return Profile::axOnly;
  if ([bundle isEqual:@"com.sublimetext.4"]) return Profile::sublime;
  if ([bundle isEqual:@"com.microsoft.VSCode"]) return Profile::vsCode;
  if ([bundle isEqual:@"com.jetbrains.intellij.ce"]) return Profile::idea;
  if ([bundle isEqual:@"com.apple.dt.Xcode"]) return Profile::xcode;
  if ([bundle isEqual:@"com.apple.iBooksX"]) return Profile::books;
  if ([bundle isEqual:@"com.apple.Safari"]) return Profile::safari;
  static NSSet *standard = [NSSet setWithArray:@[
    @"com.google.Chrome", @"com.microsoft.edgemac", @"org.mozilla.firefox", @"app.zen-browser.zen",
    @"com.googlecode.iterm2", @"dev.warp.Warp-Stable", @"dev.warp.Warp-Preview",
    @"com.foxitsoftware.FoxitReaderLite", @"com.foxit-software.Foxit.PDF.Reader",
    @"com.foxit-software.Foxit.PDF.Editor", @"com.readdle.PDFExpert-Mac", @"org.zotero.zotero",
    @"com.microsoft.Word", @"com.microsoft.Powerpoint", @"com.apple.iWork.Pages",
    @"com.apple.iWork.Keynote", @"com.apple.iWork.Numbers", @"com.apple.freeform",
    @"com.tencent.xinWeChat", @"com.openai.chat"
  ]];
  return [standard containsObject:bundle] ? Profile::standard : Profile::axOnly;
}

inline bool canCopy(Profile app, NSString *role, NSString *subrole,
                    AXError textError, AXError rangeError, bool hasRange) {
  if (app == Profile::axOnly || !role || [subrole isEqual:@"AXSecureTextField"]) return false;
  if (app == Profile::sublime)
    return [role isEqual:@"AXWindow"] && [subrole isEqual:@"AXStandardWindow"] &&
           textError == kAXErrorAttributeUnsupported && rangeError == kAXErrorAttributeUnsupported;
  // Don't turn an AX timeout, revoked permission, or a destroyed element into a copy.
  auto available = [app](AXError error) {
    return error == kAXErrorSuccess || error == kAXErrorNoValue ||
           error == kAXErrorAttributeUnsupported || (app == Profile::xcode && error == kAXErrorFailure);
  };
  if (!available(textError) || !available(rangeError)) return false;
  // IntelliJ may copy an entire line with no selection and no reliable pasteboard flag.
  if (app == Profile::idea && !hasRange) return false;
  if ([role isEqual:@"AXWindow"]) return [subrole isEqual:@"AXStandardWindow"];
  static NSSet *roles = [NSSet setWithArray:@[
    @"AXTextField", @"AXTextArea", @"AXStaticText", @"AXWebArea", @"AXGroup",
    @"AXScrollArea", @"AXDocument", @"AXLayoutArea", @"AXCell", @"AXTable", @"AXUnknown"
  ]];
  return hasRange || [roles containsObject:role];
}

inline bool isCopyCommand(NSString *identifier, NSString *key, NSNumber *modifiers, NSString *title) {
  if ([identifier isEqual:@"copy:"]) return true;
  // Electron and cross-platform menus may expose no selector. Require both
  // the standard shortcut and an exact Copy title, never Copy Link or Cut.
  if (![key.uppercaseString isEqual:@"C"] || ![modifiers isEqual:@0]) return false;
  static NSSet *names = [NSSet setWithArray:@[
    @"Copy", @"拷贝", @"拷貝", @"复制", @"複製", @"コピー", @"복사", @"Kopieren",
    @"Copier", @"Copiar", @"Copia", @"Kopiëren", @"Копировать", @"Kopiuj"
  ]];
  return [names containsObject:title];
}

inline NSString *excerpt(NSString *text) {
  if (![text hasPrefix:@"“"]) return text;
  static NSRegularExpression *wrapper = [NSRegularExpression regularExpressionWithPattern:
    @"^“(.+?)”\\s+(?:Excerpt From\\b.+?This material may be protected by copyright\\.|"
     "摘.+?版[权權]保[护護]。)\\s*$"
    options:NSRegularExpressionDotMatchesLineSeparators error:nil];
  NSTextCheckingResult *match = [wrapper firstMatchInString:text options:0 range:NSMakeRange(0, text.length)];
  return match ? [text substringWithRange:[match rangeAtIndex:1]] : text;
}

inline bool sensitive(NSArray<NSPasteboardType> *types) {
  return [types containsObject:@"org.nspasteboard.ConcealedType"] ||
         [types containsObject:@"org.nspasteboard.TransientType"];
}

// This snapshot is only used for restoration, never as translation input.
inline NSArray<NSPasteboardItem *> *snapshot(NSPasteboard *board) {
  NSArray<NSPasteboardItem *> *items = board.pasteboardItems;
  if (!items || items.count > 64) return nil;
  NSUInteger remaining = 16 * 1024 * 1024;
  NSMutableArray *saved = [NSMutableArray array];
  for (NSPasteboardItem *item in items) {
    if (!item.types.count || sensitive(item.types)) return nil;
    NSPasteboardItem *backup = [NSPasteboardItem new];
    for (NSPasteboardType type in item.types) {
      NSData *data = [item dataForType:type];
      if (!data || data.length > remaining || ![backup setData:data forType:type]) return nil;
      remaining -= data.length;
    }
    [saved addObject:backup];
  }
  return saved;
}

inline bool selectedCopy(NSPasteboard *board, Profile app, bool hasRange) {
  if ([board.types containsObject:NSPasteboardTypeFileURL]) return false;
  if (app == Profile::sublime) {
    // Build 4180: little-endian version 3 followed by the whole-line flag.
    NSData *extra = [board dataForType:@"sublime-text-extra"];
    const uint8_t selected[] = {3, 0, 0, 0, 0};
    return extra.length >= sizeof(selected) && !memcmp(extra.bytes, selected, sizeof(selected));
  }
  if (app == Profile::vsCode) {
    NSData *data = [board dataForType:@"vscode-editor-data"];
    if (!data) return hasRange;
    if (data.length > 65536) return false;
    id meta = [NSJSONSerialization JSONObjectWithData:data options:0 error:nil];
    return [meta isKindOfClass:NSDictionary.class] && meta[@"isFromEmptySelection"] == (__bridge id)kCFBooleanFalse;
  }
  return true;
}

inline NSString *readCopy(NSPasteboard *board, NSString *bundle, bool hasRange,
                          BOOL (^focused)(void), BOOL (^pressCopy)(void)) {
  Profile app = profile(bundle);
  if (app == Profile::axOnly || (app == Profile::idea && !hasRange) || !focused()) return nil;
#if __MAC_OS_X_VERSION_MAX_ALLOWED >= 150400
  if (@available(macOS 15.4, *)) {
    if (board.accessBehavior == NSPasteboardAccessBehaviorAlwaysDeny) return nil;
  }
#endif
  NSInteger before = board.changeCount;
  NSArray *saved = snapshot(board);
  if (!saved || !focused() || board.changeCount != before || !pressCopy()) return nil;

  // Safari sometimes publishes its data later. Stop as soon as it arrives.
  int polls = app == Profile::safari ? 80 : 40;
  while (board.changeCount == before && polls-- > 0)
    [NSThread sleepForTimeInterval:0.005];
  if (board.changeCount != before + 1 || sensitive(board.types)) return nil;
  NSString *source = [board stringForType:@"org.nspasteboard.source"];
  if (source.length && ![source isEqual:bundle]) return nil;
  if (app == Profile::sublime && ![board dataForType:@"sublime-text-extra"]) return nil;
  if (!focused() && !source.length && app != Profile::sublime) return nil;

  NSString *text = selectedCopy(board, app, hasRange) ? [board stringForType:NSPasteboardTypeString] : nil;
  if (board.changeCount != before + 1) return nil;
  [board clearContents];
  if (saved.count && ![board writeObjects:saved]) return nil;
  return focused() ? text : nil;
}
}
