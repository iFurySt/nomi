#pragma once
#include "selection-copy.h"

namespace selection {
// WeChat can expose a usable Copy command but no focused element. A standard
// window is only an identity check for menu copy, never a source of text.
struct Focus {
  id element = nil;
  bool windowOnly = false;

  bool matches(const Focus &other) const {
    return element && other.element && windowOnly == other.windowOnly &&
           CFEqual((__bridge CFTypeRef)element, (__bridge CFTypeRef)other.element);
  }
};

template <typename Attribute>
inline Focus readFocus(Profile profile, AXUIElementRef app, bool secureInput, Attribute get) {
  AXError status;
  id field = get(app, kAXFocusedUIElementAttribute, &status);
  if (field) {
    if (status != kAXErrorSuccess || CFGetTypeID((__bridge CFTypeRef)field) != AXUIElementGetTypeID())
      return {};
    return {field};
  }
  if (secureInput || profile == Profile::axOnly || profile == Profile::idea ||
      (status != kAXErrorNoValue && status != kAXErrorAttributeUnsupported)) return {};
  id window = get(app, kAXFocusedWindowAttribute, &status);
  if (status != kAXErrorSuccess || !window ||
      CFGetTypeID((__bridge CFTypeRef)window) != AXUIElementGetTypeID()) return {};
  AXUIElementRef target = (__bridge AXUIElementRef)window;
  if (![get(target, kAXRoleAttribute, nullptr) isEqual:@"AXWindow"] ||
      ![get(target, kAXSubroleAttribute, nullptr) isEqual:@"AXStandardWindow"]) return {};
  return {window, true};
}

// nil means AX had no answer. An empty string is a definitive stop (secure
// field, caret only, invalid range, or over budget), never a request to copy.
struct FieldResult {
  NSString *text;
  bool tooLong = false;
  bool allowCopy = false;
  bool hasRange = false;
};

inline FieldResult readField(Profile app, uint32_t limit,
                             id (^attribute)(CFStringRef, AXError *),
                             NSString *(^lookup)(CFStringRef, id)) {
  AXError subroleError, textError, rangeError;
  id subrole = attribute(kAXSubroleAttribute, &subroleError);
  if ([subrole isEqual:(__bridge NSString *)kAXSecureTextFieldSubrole] ||
      subroleError == kAXErrorCannotComplete || subroleError == kAXErrorInvalidUIElement)
    return {@""};
  id text = attribute(kAXSelectedTextAttribute, &textError);
  if ([text isKindOfClass:NSString.class] && [text length]) return {text};

  // WebKit and Chromium can expose only opaque markers, even when selected
  // text is an empty string. Never request the field's entire value.
  id markers = attribute(CFSTR("AXSelectedTextMarkerRange"), nullptr);
  if (markers) {
    NSString *marked = lookup(CFSTR("AXStringForTextMarkerRange"), markers);
    if (marked.length) return {marked};
  }

  id range = attribute(kAXSelectedTextRangeAttribute, &rangeError);
  if (!range && app != Profile::sublime) {
    id ranges = attribute(kAXSelectedTextRangesAttribute, nullptr);
    if ([ranges isKindOfClass:NSArray.class] && [ranges count] == 1) range = [ranges firstObject];
  }
  if (range) {
    CFRange span;
    if (CFGetTypeID((__bridge CFTypeRef)range) != AXValueGetTypeID() ||
        !AXValueGetValue((__bridge AXValueRef)range, kAXValueTypeCFRange, &span) ||
        span.location < 0 || span.length <= 0) return {@""};
    if (span.length > limit) return {@"", true};
    NSString *selected = lookup(kAXStringForRangeParameterizedAttribute, range);
    if (!selected.length) selected = lookup(kAXAttributedStringForRangeParameterizedAttribute, range);
    if (selected.length) return {selected};
  }
  bool allowed = app != Profile::axOnly &&
      canCopy(app, attribute(kAXRoleAttribute, nullptr), subrole, textError, rangeError, range != nil);
  return {nil, false, allowed, range != nil};
}
}
