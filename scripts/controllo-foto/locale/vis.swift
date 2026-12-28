import Foundation
import Vision
import CoreImage
import ImageIO

func load(_ p: String) -> CGImage? {
    guard let s = CGImageSourceCreateWithURL(URL(fileURLWithPath: p) as CFURL, nil) else { return nil }
    return CGImageSourceCreateImageAtIndex(s, 0, nil)
}
func box(_ r: CGRect) -> [Double] { [Double(r.minX), Double(r.minY), Double(r.width), Double(r.height)] }

struct Det { var faces:[[Double]]=[]; var facesConf:[Double]=[]; var humans:[[Double]]=[]; var humConf:[Double]=[] }

func detect(_ img: CGImage, orient: CGImagePropertyOrientation = .up) -> Det {
    let h = VNImageRequestHandler(cgImage: img, orientation: orient, options: [:])
    let f = VNDetectFaceRectanglesRequest()
    let u = VNDetectHumanRectanglesRequest(); u.upperBodyOnly = false
    try? h.perform([f,u])
    var d = Det()
    for o in f.results ?? [] { d.faces.append(box(o.boundingBox)); d.facesConf.append(Double(o.confidence)) }
    for o in u.results ?? [] { d.humans.append(box(o.boundingBox)); d.humConf.append(Double(o.confidence)) }
    return d
}

let lines = try! String(contentsOfFile: CommandLine.arguments[1], encoding: .utf8).split(separator: "\n")
let out = FileHandle(forWritingAtPath: CommandLine.arguments[2]) ?? { FileManager.default.createFile(atPath: CommandLine.arguments[2], contents: nil); return FileHandle(forWritingAtPath: CommandLine.arguments[2])! }()
out.seekToEndOfFile()
for l in lines {
    let parts = l.split(separator: "\t"); let id = String(parts[0]); let path = String(parts[1])
    let t0 = Date()
    guard let img = load(path) else { continue }
    var r: [String: Any] = ["id": id, "w": img.width, "h": img.height]
    // 1) persone a piena misura
    let d = detect(img)
    r["faces"] = d.faces; r["faces_conf"] = d.facesConf; r["humans"] = d.humans; r["hum_conf"] = d.humConf
    // 2) persone sulle 4 parti (2x2 con sovrapposizione 20%), ingrandite x2
    var tf: [[Double]] = []; var th: [[Double]] = []; var thc: [Double] = []; var tfc: [Double] = []
    let W = Double(img.width), H = Double(img.height)
    for (i,j) in [(0,0),(1,0),(0,1),(1,1)] {
        let cw = W*0.6, ch = H*0.6, x0 = Double(i)*(W-cw), y0 = Double(j)*(H-ch)
        guard let c = img.cropping(to: CGRect(x: x0, y: y0, width: cw, height: ch)) else { continue }
        // ingrandisci x2
        let ctx = CGContext(data: nil, width: Int(cw*2), height: Int(ch*2), bitsPerComponent: 8, bytesPerRow: 0, space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue)!
        ctx.interpolationQuality = .high; ctx.draw(c, in: CGRect(x: 0, y: 0, width: cw*2, height: ch*2))
        let big = ctx.makeImage()!
        let dd = detect(big)
        // coordinate normalizzate Vision: origine in basso a sinistra; riporto all'immagine intera
        func back(_ b: [Double]) -> [Double] {
            let yTopTile = y0 // y0 è dall'alto nell'immagine
            let bx = (x0 + b[0]*cw)/W
            let byTop = (yTopTile + (1 - b[1] - b[3])*ch)/H
            return [bx, 1 - byTop - b[3]*ch/H, b[2]*cw/W, b[3]*ch/H]
        }
        tf += dd.faces.map(back); tfc += dd.facesConf; th += dd.humans.map(back); thc += dd.humConf
    }
    r["t_faces"] = tf; r["t_faces_conf"] = tfc; r["t_humans"] = th; r["t_hum_conf"] = thc
    // 3) testo (targhe) a piena misura
    let tr = VNRecognizeTextRequest(); tr.recognitionLevel = .accurate; tr.usesLanguageCorrection = false; tr.recognitionLanguages = ["it-IT","en-US"]
    try? VNImageRequestHandler(cgImage: img, options: [:]).perform([tr])
    r["text"] = (tr.results ?? []).compactMap { o -> [String: Any]? in
        guard let c = o.topCandidates(1).first else { return nil }
        return ["s": c.string, "c": Double(c.confidence), "b": box(o.boundingBox)] }
    // 4) rotazione: orizzonte + classificazione e testo/volti nelle 4 rotazioni
    let hz = VNDetectHorizonRequest(); try? VNImageRequestHandler(cgImage: img, options: [:]).perform([hz])
    if let o = hz.results?.first { r["horizon"] = Double(o.angle) * 180 / Double.pi }
    var rot: [String: Any] = [:]
    for (name, o) in [("0", CGImagePropertyOrientation.up), ("90", .right), ("180", .down), ("270", .left)] {
        let h = VNImageRequestHandler(cgImage: img, orientation: o, options: [:])
        let cl = VNClassifyImageRequest()
        let tx = VNRecognizeTextRequest(); tx.recognitionLevel = .fast; tx.usesLanguageCorrection = true
        let fc = VNDetectFaceRectanglesRequest()
        let hu = VNDetectHumanRectanglesRequest(); hu.upperBodyOnly = false
        try? h.perform([cl, tx, fc, hu])
        var top: [[String: Any]] = []
        for o in (cl.results ?? []).prefix(5) { top.append(["l": o.identifier, "c": Double(o.confidence)]) }
        if name == "0" {
            var tutte: [[String: Any]] = []
            for o in cl.results ?? [] where o.confidence >= 0.05 { tutte.append(["l": o.identifier, "c": Double(o.confidence)]) }
            r["labels"] = tutte
        }
        var tc: Double = 0
        for o in tx.results ?? [] { if let c = o.topCandidates(1).first { tc += Double(c.confidence) * Double(c.string.count) } }
        var hm: Double = 0
        for o in hu.results ?? [] { hm = max(hm, Double(o.confidence)) }
        let nf: Int = (fc.results ?? []).count
        var e: [String: Any] = [:]; e["top"] = top; e["txt"] = tc; e["faces"] = nf; e["hum"] = hm
        rot[name] = e
    }
    r["rot"] = rot
    r["sec"] = Date().timeIntervalSince(t0)
    let data = try! JSONSerialization.data(withJSONObject: r)
    out.write(data); out.write("\n".data(using: .utf8)!)
}
