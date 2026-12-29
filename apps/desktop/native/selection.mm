// Read only the focused selection on demand. Keep AX and the app-specific
// Copy fallback off the Electron main thread.
#import <Cocoa/Cocoa.h>
#import <ApplicationServices/ApplicationServices.h>
#import <Carbon/Carbon.h>
#import <NaturalLanguage/NaturalLanguage.h>
#include <node_api.h>
#include <cstring>
#include <string>
#include "selection-ax.h"

namespace {
// Electron's WebContents.focus() also orders its window to the front. After
// showInactive(), give only the nonactivating panel keyboard input instead.
napi_value makePanelKey(napi_env env, napi_callback_info info) {
  size_t argc = 1, length = 0;
  napi_value arg, result;
  napi_get_cb_info(env, info, &argc, &arg, nullptr, nullptr);
  void *bytes = nullptr;
  bool buffer = false, matched = false;
  if (NSThread.isMainThread && argc && napi_is_buffer(env, arg, &buffer) == napi_ok && buffer &&
      napi_get_buffer_info(env, arg, &bytes, &length) == napi_ok && length == sizeof(void *)) {
    // Compare Electron's NSView handle against live views without dereferencing it.
    void *handle;
    std::memcpy(&handle, bytes, sizeof(handle));
    for (NSWindow *window in NSApp.windows) {
      if ((__bridge void *)window.contentView != handle ||
          !(window.styleMask & NSWindowStyleMaskNonactivatingPanel)) continue;
      matched = true;
      if (window.visible && !window.keyWindow) [window makeKeyWindow];
      break;
    }
  }
  napi_get_boolean(env, matched, &result);
  return result;
}

struct Read {
  napi_async_work work;
  napi_deferred result;
  pid_t pid;
  uint32_t limit;
  bool tooLong;
  NSString *bundle;
  NSString *text;
};

id attribute(AXUIElementRef element, CFStringRef name, AXError *error = nullptr) {
  CFTypeRef value = nullptr;
  AXError status = AXUIElementCopyAttributeValue(element, name, &value);
  if (error) *error = status;
  return CFBridgingRelease(value);
}

// Search only the top-level menus. Never send keystrokes to whichever app
// happens to be in front when a slow Accessibility query completes.
NSString *menuSelection(AXUIElementRef app, selection::Focus target, Read *read, bool hasRange) {
  id bar = attribute(app, kAXMenuBarAttribute);
  if (!bar) return nil;
  auto focused = ^BOOL {
    if (NSWorkspace.sharedWorkspace.frontmostApplication.processIdentifier != read->pid) return NO;
    auto current = selection::readFocus(selection::profile(read->bundle), app,
                                        IsSecureEventInputEnabled(), attribute);
    if (!target.matches(current)) return NO;
    if (target.windowOnly) return YES;
    AXError status;
    id subrole = attribute((__bridge AXUIElementRef)target.element, kAXSubroleAttribute, &status);
    return status != kAXErrorCannotComplete && status != kAXErrorInvalidUIElement &&
           ![subrole isEqual:@"AXSecureTextField"];
  };
  const CFAbsoluteTime deadline = CFAbsoluteTimeGetCurrent() + 0.4;
  for (id top in attribute((__bridge AXUIElementRef)bar, kAXChildrenAttribute)) {
    if (CFAbsoluteTimeGetCurrent() > deadline) return nil;
    for (id menu in attribute((__bridge AXUIElementRef)top, kAXChildrenAttribute)) {
      for (id item in attribute((__bridge AXUIElementRef)menu, kAXChildrenAttribute)) {
        AXUIElementRef command = (__bridge AXUIElementRef)item;
        if (CFAbsoluteTimeGetCurrent() > deadline) return nil;
        AXUIElementSetMessagingTimeout(command, 0.15);
        id identifier = attribute(command, kAXIdentifierAttribute);
        if (![identifier isEqual:@"copy:"]) {
          NSString *key = attribute(command, kAXMenuItemCmdCharAttribute);
          if (![key isKindOfClass:NSString.class] || ![key.uppercaseString isEqual:@"C"]) continue;
          if (!selection::isCopyCommand(identifier, key, attribute(command, kAXMenuItemCmdModifiersAttribute),
                                        attribute(command, kAXTitleAttribute))) continue;
        }
        if (![attribute(command, kAXEnabledAttribute) boolValue]) return nil;
        return selection::readCopy(NSPasteboard.generalPasteboard, read->bundle, hasRange, focused, ^BOOL {
          return [attribute(command, kAXEnabledAttribute) boolValue] &&
                 NSWorkspace.sharedWorkspace.frontmostApplication.processIdentifier == read->pid &&
                 AXUIElementPerformAction(command, kAXPressAction) == kAXErrorSuccess;
        });
      }
    }
  }
  return nil;
}

NSString *rangeText(AXUIElementRef field, CFStringRef key, id range) {
  CFTypeRef value = nullptr;
  AXUIElementCopyParameterizedAttributeValue(field, key, (__bridge CFTypeRef)range, &value);
  id text = CFBridgingRelease(value);
  if ([text isKindOfClass:NSAttributedString.class]) text = [text string];
  return [text isKindOfClass:NSString.class] && [text length] ? text : nil;
}

void execute(napi_env, void *data) {
  @autoreleasepool {
    auto *read = static_cast<Read *>(data);
    if (read->pid <= 0 || read->pid == getpid()) return;
    AXUIElementRef app = AXUIElementCreateApplication(read->pid);
    AXUIElementSetMessagingTimeout(app, 0.25);
    auto profile = selection::profile(read->bundle);
    selection::Focus initial;
    for (int attempt = 0; attempt < 2; ++attempt) {
      auto focus = selection::readFocus(profile, app, IsSecureEventInputEnabled(), attribute);
      selection::FieldResult result{};
      if (focus.windowOnly) {
        // A failed or rejected field read must never downgrade to window copy.
        if (attempt && !initial.matches(focus)) break;
        result.allowCopy = true;
      } else if (focus.element) {
        AXUIElementRef field = (__bridge AXUIElementRef)focus.element;
        AXUIElementSetMessagingTimeout(field, 0.25);
        result = selection::readField(profile, read->limit,
          ^id(CFStringRef key, AXError *error) { return attribute(field, key, error); },
          ^NSString *(CFStringRef key, id range) { return rangeText(field, key, range); });
      }
      if (result.text) {
        read->text = result.text;
        read->tooLong = result.tooLong;
        break;
      }
      // Chromium builds its AX tree lazily. Retry once before touching Copy.
      if (!attempt && profile != selection::Profile::sublime &&
          AXUIElementSetAttributeValue(app, CFSTR("AXManualAccessibility"), kCFBooleanTrue) == kAXErrorSuccess) {
        initial = focus;
        [NSThread sleepForTimeInterval:0.08];
        continue;
      }
      if (result.allowCopy) read->text = menuSelection(app, focus, read, result.hasRange);
      break;
    }
    if (profile == selection::Profile::books && read->text.length <= read->limit)
      read->text = selection::excerpt(read->text);
    CFRelease(app);
  }
}

void complete(napi_env env, napi_status status, void *data) {
  auto *read = static_cast<Read *>(data);
  napi_value value;
  if (status != napi_ok || NSWorkspace.sharedWorkspace.frontmostApplication.processIdentifier != read->pid)
    read->text = nil;
  if (read->tooLong || read->text.length > read->limit) napi_get_null(env, &value);
  else napi_create_string_utf8(env, read->text.UTF8String ?: "", NAPI_AUTO_LENGTH, &value);
  napi_resolve_deferred(env, read->result, value);
  napi_delete_async_work(env, read->work);
  delete read;
}

napi_value selectedText(napi_env env, napi_callback_info info) {
  size_t argc = 1;
  napi_value arg, name, promise;
  napi_get_cb_info(env, info, &argc, &arg, nullptr, nullptr);
  auto *read = new Read{};
  NSRunningApplication *front = NSWorkspace.sharedWorkspace.frontmostApplication;
  read->pid = front.processIdentifier;
  read->bundle = front.bundleIdentifier;
  if (argc) napi_get_value_uint32(env, arg, &read->limit);
  napi_create_promise(env, &read->result, &promise);
  napi_create_string_utf8(env, "Nomi selection", NAPI_AUTO_LENGTH, &name);
  napi_create_async_work(env, nullptr, name, execute, complete, read, &read->work);
  napi_queue_async_work(env, read->work);
  return promise;
}

// Detection never reads the focused application. Keep model initialization off
// Electron's main thread and bound the amount of work while typing.
struct Detection {
  napi_async_work work;
  napi_deferred result;
  std::u16string sample;
  NSString *language;
  bool tokenize;
  NSArray<NSString *> *words;
};

void recognize(napi_env, void *data) {
  @autoreleasepool {
    auto *job = static_cast<Detection *>(data);
    NSString *sample = [[NSString alloc] initWithCharacters:(const unichar *)job->sample.data()
                                                   length:job->sample.size()];
    if (job->tokenize) {
      @try {
        NLTokenizer *tokenizer = [[NLTokenizer alloc] initWithUnit:NLTokenUnitWord];
        tokenizer.string = sample;
        NSMutableArray<NSString *> *words = [NSMutableArray array];
        for (NSValue *range in [tokenizer tokensForRange:NSMakeRange(0, sample.length)])
          [words addObject:[sample substringWithRange:range.rangeValue]];
        job->words = words;
      } @catch (NSException *) {
        // Search remains usable with literal terms only.
        job->words = nil;
      }
      return;
    }
    if ([sample rangeOfCharacterFromSet:NSCharacterSet.letterCharacterSet].location == NSNotFound)
      return;
    NLLanguageRecognizer *recognizer = [NLLanguageRecognizer new];
    [recognizer processString:sample];
    job->language = recognizer.dominantLanguage;
    // A single Latin word can have several weak candidates. Prefer English
    // only for ambiguous ASCII words, without biasing sentences or scripts.
    if (job->language && sample.length <= 16 && [sample rangeOfString:@"^[a-zA-Z]+$"
                                             options:NSRegularExpressionSearch].location != NSNotFound) {
      NSDictionary<NLLanguage, NSNumber *> *scores = [recognizer languageHypothesesWithMaximum:5];
      const double best = scores[job->language].doubleValue;
      NSNumber *english = scores[NLLanguageEnglish];
      // Very weak winners ("Auto", "handy") can put English just below 10%.
      if (sample.length <= 2 || (best < 0.25 && english) ||
          (best < 0.5 && english.doubleValue >= 0.1))
        job->language = NLLanguageEnglish;
    }
  }
}

void detected(napi_env env, napi_status status, void *data) {
  auto *job = static_cast<Detection *>(data);
  napi_value value;
  if (job->tokenize) {
    NSUInteger count = status == napi_ok ? job->words.count : 0;
    napi_create_array_with_length(env, count, &value);
    for (NSUInteger i = 0; i < count; i++) {
      napi_value word;
      napi_create_string_utf8(env, job->words[i].UTF8String, NAPI_AUTO_LENGTH, &word);
      napi_set_element(env, value, i, word);
    }
  } else if (status != napi_ok || !job->language || [job->language isEqual:NLLanguageUndetermined])
    napi_get_null(env, &value);
  else napi_create_string_utf8(env, job->language.UTF8String, NAPI_AUTO_LENGTH, &value);
  napi_resolve_deferred(env, job->result, value);
  napi_delete_async_work(env, job->work);
  delete job;
}

napi_value queueText(napi_env env, napi_callback_info info, bool tokenize) {
  size_t argc = 1, length = 0;
  napi_value arg, name, promise;
  napi_get_cb_info(env, info, &argc, &arg, nullptr, nullptr);
  auto *job = new Detection{};
  job->tokenize = tokenize;
  job->sample.resize(tokenize ? 49 : 2049);
  if (argc) napi_get_value_string_utf16(env, arg, job->sample.data(), job->sample.size(), &length);
  job->sample.resize(length);
  napi_create_promise(env, &job->result, &promise);
  napi_create_string_utf8(env, "Nomi language", NAPI_AUTO_LENGTH, &name);
  napi_create_async_work(env, nullptr, name, recognize, detected, job, &job->work);
  napi_queue_async_work(env, job->work);
  return promise;
}

napi_value detect(napi_env env, napi_callback_info info) {
  return queueText(env, info, false);
}

napi_value tokenizeSearch(napi_env env, napi_callback_info info) {
  return queueText(env, info, true);
}
}

napi_value heicPreview(napi_env, napi_callback_info);

NAPI_MODULE_INIT() {
  napi_property_descriptor properties[] = {
    {"heicPreview", nullptr, heicPreview, nullptr, nullptr, nullptr, napi_default, nullptr},
    {"makePanelKey", nullptr, makePanelKey, nullptr, nullptr, nullptr, napi_default, nullptr},
    {"selectedText", nullptr, selectedText, nullptr, nullptr, nullptr, napi_default, nullptr},
    {"detect", nullptr, detect, nullptr, nullptr, nullptr, napi_default, nullptr},
    {"tokenizeSearch", nullptr, tokenizeSearch, nullptr, nullptr, nullptr, napi_default, nullptr},
  };
  napi_define_properties(env, exports, sizeof(properties) / sizeof(properties[0]), properties);
  return exports;
}
