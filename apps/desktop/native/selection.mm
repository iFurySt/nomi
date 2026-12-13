// Read only the focused selection, on demand, without synthesizing keystrokes
// or consulting the pasteboard. An unresponsive app must not block Electron.
#import <Cocoa/Cocoa.h>
#import <ApplicationServices/ApplicationServices.h>
#import <NaturalLanguage/NaturalLanguage.h>
#include <node_api.h>
#include <string>

namespace {
struct Read {
  napi_async_work work;
  napi_deferred result;
  pid_t pid;
  uint32_t limit;
  bool tooLong;
  NSString *text;
};

id attribute(AXUIElementRef element, CFStringRef name) {
  CFTypeRef value = nullptr;
  AXUIElementCopyAttributeValue(element, name, &value);
  return CFBridgingRelease(value);
}

NSString *selection(AXUIElementRef app, Read *read) {
  id focus = attribute(app, kAXFocusedUIElementAttribute);
  if (!focus || CFGetTypeID((__bridge CFTypeRef)focus) != AXUIElementGetTypeID()) return nil;
  AXUIElementRef field = (__bridge AXUIElementRef)focus;
  AXUIElementSetMessagingTimeout(field, 0.25);
  if ([attribute(field, kAXSubroleAttribute) isEqual:(__bridge NSString *)kAXSecureTextFieldSubrole])
    return @"";
  id text = attribute(field, kAXSelectedTextAttribute);
  if ([text isKindOfClass:NSString.class]) return text;

  // Some providers expose only the range and a parameterized text lookup.
  id range = attribute(field, kAXSelectedTextRangeAttribute);
  if (!range || CFGetTypeID((__bridge CFTypeRef)range) != AXValueGetTypeID()) return nil;
  CFRange span;
  if (!AXValueGetValue((__bridge AXValueRef)range, kAXValueTypeCFRange, &span) ||
      span.location < 0 || span.length <= 0) return @"";
  if (span.length > read->limit) {
    read->tooLong = true;
    return @"";
  }
  CFTypeRef value = nullptr;
  AXUIElementCopyParameterizedAttributeValue(field, kAXStringForRangeParameterizedAttribute,
                                            (__bridge CFTypeRef)range, &value);
  text = CFBridgingRelease(value);
  return [text isKindOfClass:NSString.class] ? text : nil;
}

void execute(napi_env, void *data) {
  @autoreleasepool {
    auto *read = static_cast<Read *>(data);
    if (read->pid <= 0 || read->pid == getpid()) return;
    AXUIElementRef app = AXUIElementCreateApplication(read->pid);
    AXUIElementSetMessagingTimeout(app, 0.25);
    read->text = selection(app, read);
    // Chromium may build its accessibility tree lazily.
    if (!read->text && AXUIElementSetAttributeValue(app, CFSTR("AXManualAccessibility"),
                                                   kCFBooleanTrue) == kAXErrorSuccess) {
      [NSThread sleepForTimeInterval:0.08];
      read->text = selection(app, read);
    }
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
  read->pid = NSWorkspace.sharedWorkspace.frontmostApplication.processIdentifier;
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
};

void recognize(napi_env, void *data) {
  @autoreleasepool {
    auto *job = static_cast<Detection *>(data);
    NSString *sample = [[NSString alloc] initWithCharacters:(const unichar *)job->sample.data()
                                                   length:job->sample.size()];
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
      if (sample.length <= 2 || (scores[job->language].doubleValue < 0.5 &&
                                 scores[NLLanguageEnglish].doubleValue >= 0.1))
        job->language = NLLanguageEnglish;
    }
  }
}

void detected(napi_env env, napi_status status, void *data) {
  auto *job = static_cast<Detection *>(data);
  napi_value value;
  if (status != napi_ok || !job->language || [job->language isEqual:NLLanguageUndetermined])
    napi_get_null(env, &value);
  else napi_create_string_utf8(env, job->language.UTF8String, NAPI_AUTO_LENGTH, &value);
  napi_resolve_deferred(env, job->result, value);
  napi_delete_async_work(env, job->work);
  delete job;
}

napi_value detect(napi_env env, napi_callback_info info) {
  size_t argc = 1, length = 0;
  napi_value arg, name, promise;
  napi_get_cb_info(env, info, &argc, &arg, nullptr, nullptr);
  auto *job = new Detection{};
  job->sample.resize(2049);
  if (argc) napi_get_value_string_utf16(env, arg, job->sample.data(), job->sample.size(), &length);
  job->sample.resize(length);
  napi_create_promise(env, &job->result, &promise);
  napi_create_string_utf8(env, "Nomi language", NAPI_AUTO_LENGTH, &name);
  napi_create_async_work(env, nullptr, name, recognize, detected, job, &job->work);
  napi_queue_async_work(env, job->work);
  return promise;
}
}

NAPI_MODULE_INIT() {
  napi_property_descriptor properties[] = {
    {"selectedText", nullptr, selectedText, nullptr, nullptr, nullptr, napi_default, nullptr},
    {"detect", nullptr, detect, nullptr, nullptr, nullptr, napi_default, nullptr},
  };
  napi_define_properties(env, exports, 2, properties);
  return exports;
}
