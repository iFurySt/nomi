#pragma once
#include "selection-copy.h"

namespace selection {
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
