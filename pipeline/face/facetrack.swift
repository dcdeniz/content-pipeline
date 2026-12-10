// Face track for a video using Apple Vision. Prints JSON:
// { "width": W, "height": H, "samples": [ { "t": s, "x": cx, "y": cy, "w": fw, "h": fh } | { "t": s } ] }
// x, y are the face box centre and w, h its size, as fractions of the frame (top-left origin).
// Usage: facetrack <video> [stepSeconds=0.25]
import AVFoundation
import Foundation
import Vision

let args = CommandLine.arguments
guard args.count >= 2 else {
  FileHandle.standardError.write("usage: facetrack <video> [step]\n".data(using: .utf8)!)
  exit(2)
}
let url = URL(fileURLWithPath: args[1])
let step = args.count >= 3 ? Double(args[2]) ?? 0.25 : 0.25
let asset = AVURLAsset(url: url)
let duration = CMTimeGetSeconds(asset.duration)
let gen = AVAssetImageGenerator(asset: asset)
gen.appliesPreferredTrackTransform = true
gen.requestedTimeToleranceBefore = CMTime(value: 1, timescale: 30)
gen.requestedTimeToleranceAfter = CMTime(value: 1, timescale: 30)
gen.maximumSize = CGSize(width: 720, height: 720)

var out: [[String: Double]] = []
var W = 0.0, H = 0.0
var t = 0.0
while t < duration {
  let time = CMTime(seconds: t, preferredTimescale: 600)
  if let img = try? gen.copyCGImage(at: time, actualTime: nil) {
    W = Double(img.width); H = Double(img.height)
    let req = VNDetectFaceRectanglesRequest()
    let handler = VNImageRequestHandler(cgImage: img, options: [:])
    try? handler.perform([req])
    let faces = (req.results ?? []).sorted { $0.boundingBox.width * $0.boundingBox.height > $1.boundingBox.width * $1.boundingBox.height }
    if let f = faces.first {
      let b = f.boundingBox  // normalized, bottom-left origin
      out.append(["t": t, "x": Double(b.midX), "y": Double(1 - b.midY), "w": Double(b.width), "h": Double(b.height)])
    } else {
      out.append(["t": t])
    }
  }
  t += step
}
let json: [String: Any] = ["width": W, "height": H, "samples": out]
let data = try JSONSerialization.data(withJSONObject: json, options: [])
FileHandle.standardOutput.write(data)
