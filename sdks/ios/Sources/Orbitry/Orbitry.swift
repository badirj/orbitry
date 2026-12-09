import Foundation
import UIKit
#if canImport(AdServices)
import AdServices
#endif
import StoreKit

/// Orbitry MMP-lite for iOS. No IDFA, no fingerprinting:
/// Apple Ads through AdServices, every other network through SKAdNetwork,
/// and your own links through universal links.
public final class Orbitry {
    public struct Attribution: Decodable {
        public let installId: String?
        public let firstOpen: Bool?
        public let matchType: String?
        public let source: String
        public let campaign: String
        public let deepLinkPath: String?
    }

    public static let shared = Orbitry()
    private var ingestKey = ""
    private var endpoint = URL(string: "https://example.invalid")!
    private let defaults = UserDefaults.standard
    private let installedKey = "orbitry.installId"

    /// Call once from `application(_:didFinishLaunchingWithOptions:)`.
    /// `completion` gets the first-open attribution (only on the first launch).
    public func start(ingestKey: String, endpoint: URL, completion: ((Attribution) -> Void)? = nil) {
        self.ingestKey = ingestKey
        self.endpoint = endpoint
        guard defaults.string(forKey: installedKey) == nil else { return }
        registerSkan()
        DispatchQueue.global(qos: .utility).async { [weak self] in self?.reportInstall(completion) }
    }

    /// Pass universal links here (scene `continue userActivity` / `onOpenURL`).
    /// Returns true when it was an Orbitry link; `completion` gets the in-app path.
    @discardableResult
    public func handle(url: URL, completion: @escaping (String?) -> Void) -> Bool {
        let parts = url.pathComponents
        guard parts.count >= 3, parts[1] == "l", url.host == endpoint.host else { return false }
        post("/sdk/v1/open", ["ingestKey": ingestKey, "slug": parts[2], "platform": "ios"]) { (res: Attribution?) in
            DispatchQueue.main.async { completion(res?.deepLinkPath) }
        }
        return true
    }

    /// SKAdNetwork 4 conversion value (0-63) with a coarse value, e.g. after a trial starts.
    public func updateConversionValue(_ fine: Int, coarse: String = "low", lockWindow: Bool = false) {
        if #available(iOS 16.1, *) {
            let c: SKAdNetwork.CoarseConversionValue = coarse == "high" ? .high : coarse == "medium" ? .medium : .low
            SKAdNetwork.updatePostbackConversionValue(fine, coarseValue: c, lockWindow: lockWindow) { _ in }
        } else if #available(iOS 15.4, *) {
            SKAdNetwork.updatePostbackConversionValue(fine) { _ in }
        }
    }

    private func registerSkan() {
        if #available(iOS 15.4, *) {
            SKAdNetwork.updatePostbackConversionValue(0) { _ in }
        }
    }

    private func reportInstall(_ completion: ((Attribution) -> Void)?) {
        var body: [String: Any] = [
            "ingestKey": ingestKey,
            "platform": "ios",
            // Vendor id: stable per vendor, not an advertising id, needs no ATT prompt.
            "deviceId": UIDevice.current.identifierForVendor?.uuidString ?? UUID().uuidString,
        ]
        if let v = Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String { body["appVersion"] = v }
        if let region = Locale.current.regionCode { body["country"] = region }
        #if canImport(AdServices)
        if #available(iOS 14.3, *), let token = try? AAAttribution.attributionToken() {
            body["appleAttributionToken"] = token
        }
        #endif
        post("/sdk/v1/install", body) { [weak self] (res: Attribution?) in
            guard let self, let res, let id = res.installId else { return }
            self.defaults.set(id, forKey: self.installedKey)
            DispatchQueue.main.async { completion?(res) }
        }
    }

    private func post<T: Decodable>(_ path: String, _ body: [String: Any], _ done: @escaping (T?) -> Void) {
        var req = URLRequest(url: endpoint.appendingPathComponent(path))
        req.httpMethod = "POST"
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        req.httpBody = try? JSONSerialization.data(withJSONObject: body)
        URLSession.shared.dataTask(with: req) { data, resp, _ in
            guard let data, (resp as? HTTPURLResponse)?.statusCode == 200 else { return done(nil) }
            done(try? JSONDecoder().decode(T.self, from: data))
        }.resume()
    }
}
