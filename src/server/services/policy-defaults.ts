import { escapeHtml } from "./common";

type Ctx = { name: string; email: string; phone: string; address: string; currency: string; shipping: any; codEnabled: boolean };

const rupees = (minor: number, currency = "INR") => new Intl.NumberFormat("en-IN", { style: "currency", currency, maximumFractionDigits: 0 }).format((minor || 0) / 100);

/** Starting policy text built from the store's own settings. The admin can rewrite any of it in Settings -> Policies. */
export function defaultPolicies(c: Ctx): Record<string, string> {
  const n = escapeHtml(c.name);
  const contact = `${c.email ? ` at <strong>${escapeHtml(c.email)}</strong>` : ""}${c.phone ? `${c.email ? " or" : " on"} <strong>${escapeHtml(c.phone)}</strong>` : ""}` || "";
  const reach = contact ? `You can reach us${contact}, or through the <a href="/contact">Contact page</a>.` : `You can reach us through the <a href="/contact">Contact page</a>.`;
  const s = c.shipping ?? {};
  const days = s.estimateMinDays || s.estimateMaxDays
    ? (s.estimateMinDays && s.estimateMaxDays && s.estimateMinDays !== s.estimateMaxDays ? `${s.estimateMinDays} to ${s.estimateMaxDays} working days` : `${s.estimateMaxDays || s.estimateMinDays} working days`)
    : "a few working days";
  const charge = s.charge ? `A flat shipping charge of <strong>${rupees(s.charge, c.currency)}</strong> applies to orders below the free-delivery limit.` : "Shipping charges, where they apply, are shown at checkout before you pay.";
  const free = s.freeThreshold ? `<li><strong>Free delivery</strong> – orders of <strong>${rupees(s.freeThreshold, c.currency)}</strong> or more ship free.</li>` : "";
  const cod = c.codEnabled ? "<li><strong>Cash on delivery</strong> – available on eligible products.</li>" : "";

  return {
    shipping: `<h2>Delivery time</h2>
<p>Orders are packed with care and dispatched after payment is confirmed. Delivery usually takes <strong>${days}</strong> from dispatch, depending on your location. The estimate for each product is shown on its page.</p>
<h2>Shipping charges</h2>
<p>${charge}</p>
<ul>${free}<li><strong>Charges shown upfront</strong> – the total, including any shipping, is shown at checkout before you pay.</li></ul>
<h2>Where we deliver</h2>
<p>We deliver <strong>all over India</strong>. Just enter your full delivery address at checkout and we will take care of the rest.</p>
<h2>Tracking your order</h2>
<p>You can follow every order from <strong>My account → My orders</strong>, and we will email you when it is accepted, shipped and delivered.</p>
<h2>Delays and incorrect addresses</h2>
<ul><li>Weather, festivals or courier issues can occasionally cause delays. We will keep you informed.</li><li>Please make sure your address and phone number are correct. Orders returned because of an incorrect address may be re-shipped at your cost.</li></ul>
<h2>Need help?</h2><p>${reach}</p>`,

    returns: `<h2>Our promise</h2>
<p>We want you to be happy with every order from ${n}. If something is not right, we will help you put it right.</p>
<h2>Eligibility</h2>
<ul><li>The return period is shown on each product page. Products marked non-returnable cannot be returned.</li><li>Items must be unused, in their original condition and packaging, with all tags and accessories.</li><li>Gift items, personalised products and items damaged after delivery may not be eligible.</li></ul>
<h2>How to return</h2>
<ol><li>Open <strong>My account → My orders</strong> and choose the delivered order.</li><li>Select the item and tell us the reason for the return.</li><li>Our team reviews the request and, once approved, arranges the pickup or tells you how to send it back.</li></ol>
<h2>Damaged or wrong item</h2>
<p>If your item arrives damaged, defective or different from what you ordered, contact us as soon as possible with a photo and your order number, and we will arrange a replacement or refund.</p>
<h2>Refunds</h2>
<p>Once a returned item is received and checked, your refund is processed as described in our <a href="/page/refund">Refund policy</a>.</p>
<h2>Need help?</h2><p>${reach}</p>`,

    refund: `<h2>When you get a refund</h2>
<ul><li>A return has been approved and the item has been received and checked.</li><li>An order is cancelled before dispatch.</li><li>A product is out of stock after you have paid, or a payment is taken but the order could not be placed.</li></ul>
<h2>How refunds are paid</h2>
<ul><li><strong>Online payments</strong> (UPI, cards, net banking) are refunded to the original payment method.</li>${c.codEnabled ? "<li><strong>Cash on delivery</strong> orders are refunded to your bank account or wallet; we will contact you for the details.</li>" : ""}</ul>
<h2>How long it takes</h2>
<p>We start your refund soon after approval. After that, banks and payment providers usually take <strong>5 to 7 working days</strong> to show the amount in your account.</p>
<h2>Deductions</h2>
<p>Shipping charges are refunded only when the return is due to our error, such as a damaged, defective or wrong item. We will always tell you the exact amount before processing a refund.</p>
<h2>Need help?</h2><p>${reach}</p>`,

    cancellation: `<h2>Cancelling an order</h2>
<p>You can cancel an order <strong>before it is dispatched</strong>. Open <strong>My account → My orders</strong> and choose the order, or contact us and we will help.</p>
<h2>After dispatch</h2>
<p>Once an order has shipped it cannot be cancelled, but you can refuse delivery or return it under our <a href="/page/returns">Return policy</a>.</p>
<h2>Refunds on cancellation</h2>
<p>If you paid online, the amount is refunded to your original payment method. See the <a href="/page/refund">Refund policy</a> for timelines.</p>
<h2>Cancellations by us</h2>
<p>We may cancel an order if an item is out of stock, a pricing error occurred or we cannot deliver to your address. You will be told right away and refunded in full.</p>
<h2>Need help?</h2><p>${reach}</p>`,

    privacy: `<h2>Your privacy matters</h2>
<p>This policy explains what information ${n} collects, how we use it and the choices you have.</p>
<h2>Information we collect</h2>
<ul><li><strong>Account details</strong> – your name, email address, phone number and password (stored securely, never in plain text).</li><li><strong>Order details</strong> – delivery addresses, items bought and payment status. We do not store your card or UPI details; payments are handled by our payment provider.</li><li><strong>Usage information</strong> – basic technical data such as device type and pages visited, to keep the store working and improve it.</li></ul>
<h2>How we use it</h2>
<ul><li>To process and deliver your orders and send order updates.</li><li>To provide customer support and handle returns and refunds.</li><li>To keep the store secure and prevent fraud.</li><li>To improve our products and your shopping experience.</li></ul>
<h2>Sharing</h2>
<p>We do not sell your personal information. We share it only with trusted partners who help us run the store, such as payment providers and delivery partners, and only as needed to serve you, or where the law requires.</p>
<h2>Support messages</h2>
<p>Messages you exchange with our support team are kept so we can help you and keep a record of the conversation. For your privacy, support conversations are deleted automatically about 6 months after their last activity.</p>
<h2>Cookies</h2>
<p>We use essential cookies to keep you signed in and to remember your cart.</p>
<h2>Your choices</h2>
<p>You can view and update your details from <strong>My account</strong>. To ask us to correct or delete your information, contact us.</p>
<h2>Security</h2>
<p>We use reasonable technical and organisational measures to protect your information, but no online service can be completely risk-free.</p>
<h2>Contact</h2><p>${reach}</p>`,

    terms: `<h2>Welcome</h2>
<p>By using ${n}, you agree to these terms. Please read them carefully. If you do not agree, please do not use the store.</p>
<h2>Using the store</h2>
<ul><li>You must provide accurate information when you create an account or place an order.</li><li>You are responsible for keeping your password confidential and for activity on your account.</li><li>You agree not to misuse the store, attempt to disrupt it or use it for anything unlawful.</li></ul>
<h2>Products and pricing</h2>
<ul><li>We make every effort to show products, prices and stock accurately. If we find an error, we may correct it or cancel the affected order and refund you in full.</li><li>Prices are in Indian rupees and are shown inclusive of GST where applicable. Shipping is calculated at checkout.</li><li>Product images are for illustration; colours may vary slightly by screen.</li></ul>
<h2>Orders and payment</h2>
<p>An order is confirmed once payment is received${c.codEnabled ? " or, for cash on delivery, once we accept it" : ""}. We may decline or cancel an order for reasons such as stock, pricing errors, suspected fraud or an undeliverable address.</p>
<h2>Shipping, returns and refunds</h2>
<p>These are covered in our <a href="/page/shipping">Shipping</a>, <a href="/page/returns">Returns</a>, <a href="/page/refund">Refund</a> and <a href="/page/cancellation">Cancellation</a> policies, which form part of these terms.</p>
<h2>Messages and support</h2>
<p>You can contact us through your account and we will reply there and by email. Please keep messages respectful and lawful. Support conversations are deleted automatically about 6 months after their last message, so please save anything you need to keep.</p>
<h2>Intellectual property</h2>
<p>All content on the store, including the logo, text, images and design, belongs to ${n} or its licensors and may not be copied or reused without permission.</p>
<h2>Limitation of liability</h2>
<p>To the extent permitted by law, ${n} is not liable for indirect or consequential losses arising from the use of the store. Nothing here limits your statutory rights as a consumer.</p>
<h2>Governing law</h2>
<p>These terms are governed by the laws of India. Any disputes will be subject to the courts of the jurisdiction in which ${n} operates.</p>
<h2>Changes</h2>
<p>We may update these terms from time to time. The latest version is always on this page.</p>
<h2>Contact</h2><p>${reach}</p>`,
  };
}
