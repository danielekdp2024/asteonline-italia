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
var volti: [[Double]] = (qual.results ?? ff).map { box($0.boundingBox) + [Double($0.confidence), Double($0.faceCaptureQuality ?? -1)] }
var bcorpi: [[Double]] = (corpi.results ?? []).map { box($0.boundingBox) + [Double($0.confidence)] }
// Sulla foto intera Vision perde volti e corpi piccoli (TV, quadri, figure in fondo): si ripete su 4 riquadri
// sovrapposti (60% del lato) e si aggiungono le scoperte nuove, riportate alla foto intera.
func iou(_ p: [Double], _ q: [Double]) -> Double {
  let x0 = max(p[0], q[0]), y0 = max(p[1], q[1]), x1 = min(p[0]+p[2], q[0]+q[2]), y1 = min(p[1]+p[3], q[1]+q[3])
  let i = max(0, x1-x0) * max(0, y1-y0); return i / (p[2]*p[3] + q[2]*q[3] - i + 1e-9) }
for (ox, oy) in [(0.0, 0.0), (0.4, 0.0), (0.0, 0.4), (0.4, 0.4)] {
  let tx = ox*Double(W), ty = oy*Double(H), tw = 0.6*Double(W), th = 0.6*Double(H)
  guard let tc = cg.cropping(to: CGRect(x: tx, y: ty, width: tw, height: th)) else { continue }
  let ht = VNImageRequestHandler(cgImage: tc, options: [:])
  let ft = VNDetectFaceRectanglesRequest(); let ct = VNDetectHumanRectanglesRequest(); ct.upperBodyOnly = false
  try? ht.perform([ft, ct])
  func bt(_ r: CGRect) -> [Double] { [tx + Double(r.minX)*Double(tc.width), ty + Double(1-r.maxY)*Double(tc.height), Double(r.width)*Double(tc.width), Double(r.height)*Double(tc.height)] }
  for f in ft.results ?? [] { let b = bt(f.boundingBox); if !volti.contains(where: { iou($0, b) > 0.3 }) { volti.append(b + [Double(f.confidence), -1]) } }
  for c in ct.results ?? [] { let b = bt(c.boundingBox); if !bcorpi.contains(where: { iou($0, b) > 0.3 }) { bcorpi.append(b + [Double(c.confidence)]) } }
}
out["volti"] = volti.map { ["box": Array($0[0..<4]), "conf": $0[4], "qualita": $0[5]] }
out["corpi"] = bcorpi.map { ["box": Array($0[0..<4]), "conf": $0[4]] }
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
for (k, c) in bcorpi.enumerated() {
  let b = c; let cx = b[0] + b[2]/2, cy = b[1] + b[3]/2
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
