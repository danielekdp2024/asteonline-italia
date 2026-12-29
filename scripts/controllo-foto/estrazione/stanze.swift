// Apple Vision (locale, gratuito): che cosa mostra una foto (esterno, cucina, bagno, camera…), per scegliere foto
// diverse tra quelle estratte da un PDF. uso: stanze <foto>…  → una riga JSON per foto: {"foto", "etichette": [[nome, fiducia]…]}
import Foundation
import Vision
import ImageIO

for p in CommandLine.arguments.dropFirst() {
  var out: [String: Any] = ["foto": p]
  if let src = CGImageSourceCreateWithURL(URL(fileURLWithPath: p) as CFURL, nil),
     let cg = CGImageSourceCreateImageAtIndex(src, 0, nil) {
    let r = VNClassifyImageRequest()
    try? VNImageRequestHandler(cgImage: cg, options: [:]).perform([r])
    out["etichette"] = (r.results ?? []).filter { $0.confidence >= 0.1 }.prefix(8).map { [$0.identifier, Double(($0.confidence * 1000).rounded() / 1000)] }
  } else { out["errore"] = "illeggibile" }
  let d = try! JSONSerialization.data(withJSONObject: out)
  print(String(data: d, encoding: .utf8)!)
}
