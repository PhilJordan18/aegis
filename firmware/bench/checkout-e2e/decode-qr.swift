// Prints the text of the first QR code found in an image (PNG, JPEG, HEIC), using Apple's Vision.
// Usage: swift decode-qr.swift <image>
import Foundation
import Vision

guard CommandLine.arguments.count == 2 else {
  FileHandle.standardError.write("usage: swift decode-qr.swift <image>\n".data(using: .utf8)!)
  exit(2)
}
let request = VNDetectBarcodesRequest()
request.symbologies = [.qr]
let handler = VNImageRequestHandler(url: URL(fileURLWithPath: CommandLine.arguments[1]), options: [:])
do {
  try handler.perform([request])
} catch {
  FileHandle.standardError.write("cannot read the image: \(error.localizedDescription)\n".data(using: .utf8)!)
  exit(1)
}
guard let text = request.results?.compactMap({ $0.payloadStringValue }).first else {
  FileHandle.standardError.write("no QR code found in the image\n".data(using: .utf8)!)
  exit(1)
}
print(text)
