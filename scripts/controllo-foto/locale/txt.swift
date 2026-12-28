import Foundation
import Vision
import ImageIO
func load(_ p: String) -> CGImage? { guard let s = CGImageSourceCreateWithURL(URL(fileURLWithPath: p) as CFURL, nil) else { return nil }; return CGImageSourceCreateImageAtIndex(s, 0, nil) }
let lines = try! String(contentsOfFile: CommandLine.arguments[1], encoding: .utf8).split(separator: "\n")
FileManager.default.createFile(atPath: CommandLine.arguments[2], contents: nil)
let out = FileHandle(forWritingAtPath: CommandLine.arguments[2])!
for l in lines {
    let p = l.split(separator: "\t"); let t0 = Date()
    guard let img = load(String(p[1])) else { continue }
    let W = Double(img.width), H = Double(img.height); var ss: [String] = []
    for (i,j) in [(0,0),(1,0),(0,1),(1,1)] {
        let cw = W*0.6, ch = H*0.6
        guard let c = img.cropping(to: CGRect(x: Double(i)*(W-cw), y: Double(j)*(H-ch), width: cw, height: ch)) else { continue }
        let ctx = CGContext(data: nil, width: Int(cw*2.5), height: Int(ch*2.5), bitsPerComponent: 8, bytesPerRow: 0, space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue)!
        ctx.interpolationQuality = .high; ctx.draw(c, in: CGRect(x: 0, y: 0, width: cw*2.5, height: ch*2.5))
        let r = VNRecognizeTextRequest(); r.recognitionLevel = .accurate; r.usesLanguageCorrection = false; r.minimumTextHeight = 0.0
        try? VNImageRequestHandler(cgImage: ctx.makeImage()!, options: [:]).perform([r])
        for o in r.results ?? [] { if let c = o.topCandidates(1).first { ss.append(c.string) } }
    }
    let d = try! JSONSerialization.data(withJSONObject: ["id": String(p[0]), "t": ss, "sec": Date().timeIntervalSince(t0)] as [String: Any])
    out.write(d); out.write("\n".data(using: .utf8)!)
}
