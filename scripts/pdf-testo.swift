// Estrae il testo da PDF con gli strumenti di macOS (nessuna installazione):
// - PDFKit per i PDF con testo;
// - Vision (OCR, italiano) per le pagine scansionate (meno di 150 caratteri di testo).
//
//   swift scripts/pdf-testo.swift file1.pdf [file2.pdf …]
// Per ogni file scrive accanto <file>.txt (pagine separate da "\f") e stampa una riga JSON:
//   {"file":…, "pagine":N, "ocr":M, "caratteri":C, "secondi":S}
import Foundation
import PDFKit
import Vision
import AppKit

func ocr(_ pagina: PDFPage) -> String {
    let box = pagina.bounds(for: .mediaBox)
    let scala: CGFloat = 2.5 // circa 180 dpi
    let w = Int(box.width * scala), h = Int(box.height * scala)
    guard w > 0, h > 0,
          let ctx = CGContext(data: nil, width: w, height: h, bitsPerComponent: 8, bytesPerRow: 0,
                              space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue)
    else { return "" }
    ctx.setFillColor(NSColor.white.cgColor)
    ctx.fill(CGRect(x: 0, y: 0, width: w, height: h))
    ctx.scaleBy(x: scala, y: scala)
    pagina.draw(with: .mediaBox, to: ctx)
    guard let img = ctx.makeImage() else { return "" }
    let req = VNRecognizeTextRequest()
    req.recognitionLevel = .accurate
    req.recognitionLanguages = ["it-IT"]
    req.usesLanguageCorrection = true
    try? VNImageRequestHandler(cgImage: img, options: [:]).perform([req])
    return (req.results ?? []).compactMap { $0.topCandidates(1).first?.string }.joined(separator: "\n")
}

for percorso in CommandLine.arguments.dropFirst() {
    let inizio = Date()
    guard let doc = PDFDocument(url: URL(fileURLWithPath: percorso)) else {
        print("{\"file\":\"\(percorso)\",\"errore\":\"PDF non leggibile\"}")
        continue
    }
    var pagine: [String] = []
    var conOcr = 0
    for i in 0..<doc.pageCount {
        guard let p = doc.page(at: i) else { pagine.append(""); continue }
        var t = p.string ?? ""
        if t.trimmingCharacters(in: .whitespacesAndNewlines).count < 150 {
            let o = ocr(p)
            if o.count > t.count { t = o; conOcr += 1 }
        }
        pagine.append(t)
    }
    let testo = pagine.joined(separator: "\u{0C}")
    try? testo.write(toFile: percorso + ".txt", atomically: true, encoding: .utf8)
    let s = String(format: "%.1f", Date().timeIntervalSince(inizio))
    print("{\"file\":\"\(percorso)\",\"pagine\":\(doc.pageCount),\"ocr\":\(conOcr),\"caratteri\":\(testo.count),\"secondi\":\(s)}")
    fflush(stdout)
}
