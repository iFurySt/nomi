#import <Foundation/Foundation.h>
#import <ImageIO/ImageIO.h>
#include <node_api.h>

namespace {
struct Preview {
  napi_async_work work;
  napi_deferred result;
  NSData *input;
  NSData *output;
  bool full;
};

bool hasAuxiliary(CGImageSourceRef source, size_t index, CFStringRef type) {
  CFDictionaryRef data = CGImageSourceCopyAuxiliaryDataInfoAtIndex(source, index, type);
  if (!data) return false;
  CFRelease(data);
  return true;
}

// Apply orientation before encoding pixels. Keep EXIF/GPS out of both
// the display preview and the lossless, full-size compression input.
NSData *render(CGImageSourceRef source, bool full) {
  NSString *type = (__bridge NSString *)CGImageSourceGetType(source);
  if (!([type isEqualToString:@"public.heic"] || [type isEqualToString:@"public.heif"]) ||
      CGImageSourceGetStatus(source) != kCGImageStatusComplete) return nil;
  size_t index = CGImageSourceGetPrimaryImageIndex(source);
  NSDictionary *properties = CFBridgingRelease(CGImageSourceCopyPropertiesAtIndex(source, index, nullptr));
  double w = [properties[(__bridge NSString *)kCGImagePropertyPixelWidth] doubleValue];
  double h = [properties[(__bridge NSString *)kCGImagePropertyPixelHeight] doubleValue];
  if (!(w > 0 && h > 0 && w <= 32768 && h <= 32768 && w * h <= 64000000)) return nil;
  if (full) {
    // Do not silently flatten sequences or discard a photo's HDR gain map.
    if (CGImageSourceGetCount(source) != 1 ||
        hasAuxiliary(source, index, kCGImageAuxiliaryDataTypeHDRGainMap)) return nil;
    if (@available(macOS 15.0, *)) {
      if (hasAuxiliary(source, index, kCGImageAuxiliaryDataTypeISOGainMap)) return nil;
    }
  }
  NSDictionary *options = @{
    (__bridge NSString *)kCGImageSourceCreateThumbnailFromImageAlways: @YES,
    (__bridge NSString *)kCGImageSourceCreateThumbnailWithTransform: @YES,
    (__bridge NSString *)kCGImageSourceThumbnailMaxPixelSize: full ? @(MAX(w, h)) : @4096,
    (__bridge NSString *)kCGImageSourceShouldCacheImmediately: @YES
  };
  CGImageRef image = CGImageSourceCreateThumbnailAtIndex(source, index, (__bridge CFDictionaryRef)options);
  if (!image) return nil;
  if (full) {
    NSInteger orientation = [properties[(__bridge NSString *)kCGImagePropertyOrientation] integerValue];
    bool swap = orientation >= 5 && orientation <= 8;
    if (CGImageGetWidth(image) != (swap ? h : w) || CGImageGetHeight(image) != (swap ? w : h) ||
        CGColorSpaceUsesITUR_2100TF(CGImageGetColorSpace(image))) {
      CGImageRelease(image);
      return nil;
    }
  }
  CGImageAlphaInfo alpha = CGImageGetAlphaInfo(image);
  bool jpeg = !full && (alpha == kCGImageAlphaNone || alpha == kCGImageAlphaNoneSkipLast ||
                         alpha == kCGImageAlphaNoneSkipFirst);
  NSMutableData *data = [NSMutableData data];
  CGImageDestinationRef dest = CGImageDestinationCreateWithData(
    (__bridge CFMutableDataRef)data, jpeg ? CFSTR("public.jpeg") : CFSTR("public.png"), 1, nullptr);
  bool success = false;
  if (dest) {
    NSDictionary *settings = jpeg ? @{(__bridge NSString *)kCGImageDestinationLossyCompressionQuality: @0.94} : nil;
    CGImageDestinationAddImage(dest, image, (__bridge CFDictionaryRef)settings);
    success = CGImageDestinationFinalize(dest);
    CFRelease(dest);
  }
  CGImageRelease(image);
  return success && data.length <= (full ? 128 : 32) * 1024 * 1024 ? data : nil;
}

void decode(napi_env, void *context) {
  @autoreleasepool {
    auto *job = static_cast<Preview *>(context);
    CGImageSourceRef source = CGImageSourceCreateWithData((__bridge CFDataRef)job->input, nullptr);
    if (!source) return;
    job->output = render(source, job->full);
    CFRelease(source);
  }
}

void complete(napi_env env, napi_status status, void *context) {
  auto *job = static_cast<Preview *>(context);
  napi_value result;
  if (status != napi_ok || !job->output.length ||
      napi_create_buffer_copy(env, job->output.length, job->output.bytes, nullptr, &result) != napi_ok)
    napi_get_null(env, &result);
  napi_resolve_deferred(env, job->result, result);
  napi_delete_async_work(env, job->work);
  delete job;
}
}

napi_value heicPreview(napi_env env, napi_callback_info info) {
  size_t argc = 2, length = 0;
  napi_value args[2], name, promise;
  void *bytes = nullptr;
  napi_get_cb_info(env, info, &argc, args, nullptr, nullptr);
  if (!argc || napi_get_arraybuffer_info(env, args[0], &bytes, &length) != napi_ok ||
      !bytes || !length || length > 20 * 1024 * 1024) {
    napi_get_null(env, &promise);
    return promise;
  }
  auto *job = new Preview{};
  if (argc > 1) napi_get_value_bool(env, args[1], &job->full);
  job->input = [NSData dataWithBytes:bytes length:length];
  napi_create_promise(env, &job->result, &promise);
  napi_create_string_utf8(env, "Nomi HEIC", NAPI_AUTO_LENGTH, &name);
  if (napi_create_async_work(env, nullptr, name, decode, complete, job, &job->work) != napi_ok ||
      napi_queue_async_work(env, job->work) != napi_ok) {
    if (job->work) napi_delete_async_work(env, job->work);
    napi_value empty;
    napi_get_null(env, &empty);
    napi_resolve_deferred(env, job->result, empty);
    delete job;
  }
  return promise;
}
