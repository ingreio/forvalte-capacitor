import Capacitor
import Foundation
import StoreKit
import UIKit

/// Thin StoreKit 2 bridge. It never talks to Forvalte: the JS flow verifies with the server, then calls `finish`.
@objc(ForvaltePlugin)
public class ForvaltePlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "ForvaltePlugin"
    public let jsName = "Forvalte"
    public let pluginMethods: [CAPPluginMethod] = ["getSupport", "purchase", "restore", "finish", "manageSubscriptions"]
        .map { CAPPluginMethod(name: $0, returnType: CAPPluginReturnPromise) }

    @MainActor private var unfinished: [UInt64: Transaction] = [:]

    @MainActor private func record(_ result: VerificationResult<Transaction>) throws -> [String: Any] {
        guard case .verified(let t) = result else { throw StoreError.unverified }
        unfinished[t.id] = t
        return ["finishToken": String(t.id), "evidence": ["provider": "apple", "signedTransaction": result.jwsRepresentation]]
    }

    private func run(_ call: CAPPluginCall, _ body: @escaping @MainActor () async throws -> [String: Any]) {
        Task { @MainActor in
            do { call.resolve(try await body()) } catch { call.reject(String(describing: error)) }
        }
    }

    @objc func getSupport(_ call: CAPPluginCall) { call.resolve(["provider": "apple"]) }

    @objc func purchase(_ call: CAPPluginCall) {
        run(call) {
            guard let productId = call.getString("productId"),
                  let token = call.getString("appAccountToken").flatMap(UUID.init(uuidString:)) else { throw StoreError.invalidArguments }
            guard let product = try await Product.products(for: [productId]).first else { throw StoreError.productNotFound }
            switch try await product.purchase(options: [.appAccountToken(token)]) {
            case .success(let result): var tx = try self.record(result); tx["result"] = "purchased"; return tx
            case .userCancelled: return ["result": "cancelled"]
            case .pending: return ["result": "pending"]
            @unknown default: return ["result": "pending"]
            }
        }
    }

    /// User-initiated: syncs with the App Store, then returns what the user owns.
    @objc func restore(_ call: CAPPluginCall) {
        run(call) {
            try await AppStore.sync()
            var txs: [[String: Any]] = []
            for await result in Transaction.currentEntitlements { if let tx = try? self.record(result) { txs.append(tx) } }
            return ["transactions": txs]
        }
    }

    @objc func finish(_ call: CAPPluginCall) {
        run(call) {
            if let id = call.getString("finishToken").flatMap(UInt64.init), let t = self.unfinished.removeValue(forKey: id) { await t.finish() }
            return [:]
        }
    }

    @objc func manageSubscriptions(_ call: CAPPluginCall) {
        run(call) {
            guard let scene = UIApplication.shared.connectedScenes.first as? UIWindowScene else { throw StoreError.noWindow }
            try await AppStore.showManageSubscriptions(in: scene)
            return [:]
        }
    }

    enum StoreError: Error { case unverified, invalidArguments, productNotFound, noWindow }
}
