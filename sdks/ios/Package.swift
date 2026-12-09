// swift-tools-version:5.9
import PackageDescription

let package = Package(
    name: "Orbitry",
    platforms: [.iOS(.v14)],
    products: [.library(name: "Orbitry", targets: ["Orbitry"])],
    targets: [.target(name: "Orbitry", path: "Sources/Orbitry")]
)
