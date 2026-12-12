package io.ingreio.forvalte.capacitor

import android.content.Intent
import android.net.Uri
import com.android.billingclient.api.*
import com.android.billingclient.api.BillingClient.BillingResponseCode
import com.android.billingclient.api.BillingClient.ProductType
import com.android.billingclient.api.BillingFlowParams.SubscriptionUpdateParams.ReplacementMode
import com.getcapacitor.*
import com.getcapacitor.annotation.CapacitorPlugin

/** Thin Play Billing bridge. It never talks to Forvalte: the JS flow verifies with the server, then calls `finish`. */
@CapacitorPlugin(name = "Forvalte")
class ForvaltePlugin : Plugin(), PurchasesUpdatedListener {
    private lateinit var billing: BillingClient
    private var pendingCall: PluginCall? = null

    override fun load() {
        billing = BillingClient.newBuilder(context).setListener(this)
            .enablePendingPurchases(PendingPurchasesParams.newBuilder().enableOneTimeProducts().build()).build()
    }

    private fun connected(call: PluginCall, then: () -> Unit) {
        if (billing.isReady) return then()
        billing.startConnection(object : BillingClientStateListener {
            override fun onBillingSetupFinished(r: BillingResult) = if (r.responseCode == BillingResponseCode.OK) then() else call.reject(r.debugMessage)
            override fun onBillingServiceDisconnected() {}
        })
    }

    private fun result(kind: String, message: String? = null) = JSObject().put("result", kind).apply { message?.let { put("message", it) } }
    private fun tx(p: Purchase) = JSObject().put("finishToken", p.purchaseToken)
        .put("evidence", JSObject().put("provider", "google").put("purchaseToken", p.purchaseToken))

    @PluginMethod fun getSupport(call: PluginCall) = call.resolve(JSObject().put("provider", "google"))

    @PluginMethod fun purchase(call: PluginCall) = connected(call) {
        val productId = call.getString("productId") ?: return@connected call.reject("productId required")
        val token = call.getString("appAccountToken") ?: return@connected call.reject("appAccountToken required")
        val basePlanId = call.getString("basePlanId"); val offerId = call.getString("offerId")
        val query = QueryProductDetailsParams.newBuilder().setProductList(listOf(
            QueryProductDetailsParams.Product.newBuilder().setProductId(productId).setProductType(ProductType.SUBS).build())).build()
        billing.queryProductDetailsAsync(query) { _, products ->
            val product = products.firstOrNull() ?: return@queryProductDetailsAsync call.reject("product not found")
            val offer = product.subscriptionOfferDetails?.firstOrNull { it.basePlanId == basePlanId && it.offerId == offerId }
                ?: return@queryProductDetailsAsync call.resolve(result("offer_unavailable", "offer not available to this buyer"))
            val flow = BillingFlowParams.newBuilder().setObfuscatedAccountId(token).setProductDetailsParamsList(listOf(
                BillingFlowParams.ProductDetailsParams.newBuilder().setProductDetails(product).setOfferToken(offer.offerToken).build()))
            call.getString("oldPurchaseToken")?.let {
                flow.setSubscriptionUpdateParams(BillingFlowParams.SubscriptionUpdateParams.newBuilder()
                    .setOldPurchaseToken(it).setSubscriptionReplacementMode(replacementMode(call.getString("replacementMode"))).build())
            }
            activity.runOnUiThread {
                pendingCall = call
                val r = billing.launchBillingFlow(activity, flow.build())
                if (r.responseCode != BillingResponseCode.OK) { pendingCall = null; call.resolve(result("failed", r.debugMessage)) }
            }
        }
    }

    override fun onPurchasesUpdated(r: BillingResult, purchases: MutableList<Purchase>?) {
        val call = pendingCall ?: return
        pendingCall = null
        val p = purchases?.firstOrNull()
        call.resolve(when {
            r.responseCode == BillingResponseCode.USER_CANCELED -> result("cancelled")
            r.responseCode != BillingResponseCode.OK || p == null -> result("failed", r.debugMessage)
            p.purchaseState == Purchase.PurchaseState.PENDING -> result("pending")
            else -> tx(p).put("result", "purchased")
        })
    }

    /** Purchases Play still reports as owned, acknowledged or not; the server decides. */
    @PluginMethod fun restore(call: PluginCall) = connected(call) {
        billing.queryPurchasesAsync(QueryPurchasesParams.newBuilder().setProductType(ProductType.SUBS).build()) { r, list ->
            if (r.responseCode != BillingResponseCode.OK) return@queryPurchasesAsync call.reject(r.debugMessage)
            val txs = JSArray().apply { list.filter { it.purchaseState == Purchase.PurchaseState.PURCHASED }.forEach { put(tx(it)) } }
            call.resolve(JSObject().put("transactions", txs))
        }
    }

    @PluginMethod fun finish(call: PluginCall) = connected(call) {
        val token = call.getString("finishToken") ?: return@connected call.reject("finishToken required")
        billing.acknowledgePurchase(AcknowledgePurchaseParams.newBuilder().setPurchaseToken(token).build()) { r ->
            if (r.responseCode == BillingResponseCode.OK) call.resolve() else call.reject(r.debugMessage)
        }
    }

    @PluginMethod fun manageSubscriptions(call: PluginCall) {
        val uri = Uri.parse("https://play.google.com/store/account/subscriptions?package=${context.packageName}")
        activity.startActivity(Intent(Intent.ACTION_VIEW, uri))
        call.resolve()
    }

    private fun replacementMode(name: String?) = when (name) {
        "WITH_TIME_PRORATION" -> ReplacementMode.WITH_TIME_PRORATION
        "CHARGE_FULL_PRICE" -> ReplacementMode.CHARGE_FULL_PRICE
        "WITHOUT_PRORATION" -> ReplacementMode.WITHOUT_PRORATION
        "DEFERRED" -> ReplacementMode.DEFERRED
        else -> ReplacementMode.CHARGE_PRORATED_PRICE
    }
}
