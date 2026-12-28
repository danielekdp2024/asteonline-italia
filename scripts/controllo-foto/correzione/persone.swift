// Apple Vision (locale, gratuito): volti e maschere delle singole persone.
// uso: persone <foto> <cartella_maschere>   → stampa JSON; salva <cartella>/p<i>.png (bianco = persona) alla misura della foto
import Foundation
import Vision
import CoreImage
import ImageIO
import UniformTypeIdentifiers

let a = CommandLine.arguments
let url = URL(fileURLWithPath: a[1]); let outDir = a[2]
try? FileManager.default.createDirectory(atPath: outDir, withIntermediateDirectories: true)
guard let src = CGImageSourceCreateWithURL(url as CFURL, nil), let cg = CGImageSourceCreateImageAtIndex(src, 0, nil) else {
  print("{\"errore\":\"illeggibile\"}"); exit(0) }
let W = cg.width, H = cg.height
let h = VNImageRequestHandler(cgImage: cg, options: [:])
let facce = VNDetectFaceRectanglesRequest()
let qual = VNDetectFaceCaptureQualityRequest()
let corpi = VNDetectHumanRectanglesRequest(); corpi.upperBodyOnly = false
let ist = VNGeneratePersonInstanceMaskRequest()
try? h.perform([facce, corpi, ist])
var out: [String: Any] = ["w": W, "h": H]
func box(_ r: CGRect) -> [Double] { [Double(r.minX)*Double(W), Double(1-r.maxY)*Double(H), Double(r.width)*Double(W), Double(r.height)*Double(H)] }
let ff = facce.results ?? []
qual.inputFaceObservations = ff
try? h.perform([qual])
out["volti"] = (qual.results ?? ff).map { ["box": box($0.boundingBox), "conf": $0.confidence, "qualita": $0.faceCaptureQuality ?? -1] }
out["corpi"] = (corpi.results ?? []).map { ["box": box($0.boundingBox), "conf": $0.confidence] }
var maschere: [[String: Any]] = []
if let o = ist.results?.first {
  let ctx = CIContext()
  for i in o.allInstances {
    if let pb = try? o.generateScaledMaskForImage(forInstances: IndexSet(integer: i), from: h) {
      let ci = CIImage(cvPixelBuffer: pb)
      if let c2 = ctx.createCGImage(ci, from: ci.extent) {
        let f = "\(outDir)/p\(i).png"
        if let d = CGImageDestinationCreateWithURL(URL(fileURLWithPath: f) as CFURL, UTType.png.identifier as CFString, 1, nil) {
          CGImageDestinationAddImage(d, c2, nil); CGImageDestinationFinalize(d) }
        maschere.append(["file": f, "istanza": i]) } } }
}
out["persone"] = maschere
// sagome piccole: l'istanza sulla foto intera a volte manca. Per ogni corpo trovato si ritaglia la zona (2x) e si segmenta.
var ritagli: [[String: Any]] = []
let ctx2 = CIContext()
for (k, c) in (corpi.results ?? []).enumerated() {
  let b = box(c.boundingBox); let cx = b[0] + b[2]/2, cy = b[1] + b[3]/2
  let lw = min(Double(W), b[2]*2.2), lh = min(Double(H), b[3]*1.5)
  let x0 = max(0, min(Double(W)-lw, cx-lw/2)), y0 = max(0, min(Double(H)-lh, cy-lh/2))
  guard let cc = cg.cropping(to: CGRect(x: x0, y: y0, width: lw, height: lh)) else { continue }
  let hh = VNImageRequestHandler(cgImage: cc, options: [:])
  let sg = VNGeneratePersonSegmentationRequest(); sg.qualityLevel = .accurate; sg.outputPixelFormat = kCVPixelFormatType_OneComponent8
  let ic = VNGeneratePersonInstanceMaskRequest()
  try? hh.perform([sg, ic])
  if let o = ic.results?.first, !o.allInstances.isEmpty, let pb = try? o.generateScaledMaskForImage(forInstances: o.allInstances, from: hh) {
    let ci = CIImage(cvPixelBuffer: pb)
    if let c2 = ctx2.createCGImage(ci, from: ci.extent) {
      let f = "\(outDir)/q\(k).png"
      if let d = CGImageDestinationCreateWithURL(URL(fileURLWithPath: f) as CFURL, UTType.png.identifier as CFString, 1, nil) {
        CGImageDestinationAddImage(d, c2, nil); CGImageDestinationFinalize(d) }
      ritagli.append(["file": f, "x": Int(x0), "y": Int(y0), "w": cc.width, "h": cc.height, "istanza": true]) } }
  if let pb = sg.results?.first?.pixelBuffer {
    var ci = CIImage(cvPixelBuffer: pb)
    ci = ci.transformed(by: CGAffineTransform(scaleX: CGFloat(cc.width)/ci.extent.width, y: CGFloat(cc.height)/ci.extent.height))
    if let c2 = ctx2.createCGImage(ci, from: ci.extent) {
      let f = "\(outDir)/r\(k).png"
      if let d = CGImageDestinationCreateWithURL(URL(fileURLWithPath: f) as CFURL, UTType.png.identifier as CFString, 1, nil) {
        CGImageDestinationAddImage(d, c2, nil); CGImageDestinationFinalize(d) }
      ritagli.append(["file": f, "x": Int(x0), "y": Int(y0), "w": cc.width, "h": cc.height]) } }
}
out["ritagli"] = ritagli
let j = try! JSONSerialization.data(withJSONObject: out)
print(String(data: j, encoding: .utf8)!)
