import CoreGraphics
import Foundation
import ImageIO

for (file, w, h, alpha, orient) in [
  ("landscape", 4352, 160, false, 1), ("portrait", 640, 320, false, 6),
  ("alpha", 512, 320, true, 1), ("small", 160, 120, false, 1),
] {
  let color = CGColorSpace(name: CGColorSpace.sRGB)!
  let ctx = CGContext(
    data: nil, width: w, height: h, bitsPerComponent: 8, bytesPerRow: 4 * w, space: color,
    bitmapInfo: (alpha ? CGImageAlphaInfo.premultipliedLast : CGImageAlphaInfo.noneSkipLast)
      .rawValue)!
  var next: UInt32 = 7157
  let p = ctx.data!.assumingMemoryBound(to: UInt8.self)
  for y in 0..<h {
    for x in 0..<w {
      let i = (x + w * y) * 4
      next = next &* 1_664_525 &+ 1_013_904_223
      let noise = Int(next >> 26)
      if alpha && x < w / 3 { continue }
      p[i] = UInt8(x * 180 / w + noise)
      p[i + 1] = UInt8(y * 180 / h + noise)
      p[i + 2] = UInt8(noise + 48)
      p[i + 3] = 255
    }
  }
  let dest = CGImageDestinationCreateWithURL(
    URL(fileURLWithPath: file + ".heic") as CFURL, "public.heic" as CFString, 1, nil)!
  CGImageDestinationAddImage(
    dest, ctx.makeImage()!,
    [kCGImageDestinationLossyCompressionQuality: 1.0, kCGImagePropertyOrientation: orient]
      as CFDictionary)
  precondition(CGImageDestinationFinalize(dest))
}
