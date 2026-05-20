import React, { useEffect, useMemo, useState } from "react";
import { initializeApp } from "firebase/app";
import {
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signOut,
  updateProfile,
  getAuth,
} from "firebase/auth";
import {
  doc,
  getDoc,
  onSnapshot,
  setDoc,
  getFirestore,
  serverTimestamp,
} from "firebase/firestore";

const firebaseConfig = {
  apiKey: "AIzaSyAr_sYew8HyVjpadXNnx1TPLS8Ez2X-fC0",
  authDomain: "mobile-shop-pos-d99f7.firebaseapp.com",
  projectId: "mobile-shop-pos-d99f7",
  storageBucket: "mobile-shop-pos-d99f7.firebasestorage.app",
  messagingSenderId: "379281681315",
  appId: "1:379281681315:web:8928c9a382652814d44816"
};
const firebaseApp = initializeApp(firebaseConfig);
const auth = getAuth(firebaseApp);
const db = getFirestore(firebaseApp);

const categories = ["Phone", "Charger", "Cover", "Cable", "Headphone", "Glass", "Battery", "Accessory"];
const paymentMethods = ["Cash", "Bkash", "Nagad", "Card", "Due"];

function id() {
  if (typeof crypto !== "undefined" && crypto.randomUUID) return crypto.randomUUID();
  return `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function today() {
  return new Date().toISOString().slice(0, 10);
}

function taka(value) {
  return `৳${Number(value || 0).toLocaleString()}`;
}

function num(value) {
  const n = Number(value || 0);
  return Number.isFinite(n) ? n : 0;
}

function usernameToEmail(identifier) {
  const cleaned = String(identifier || "").trim().toLowerCase();
  if (cleaned.includes("@")) return cleaned;
  return `${cleaned}@mobileshop.local`;
}

function displayLoginName(email) {
  if (!email) return "";
  return email.endsWith("@mobileshop.local")
    ? email.replace("@mobileshop.local", "")
    : email;
}

function friendlyAuthError(error) {
  const code = error?.code || "";
  if (code.includes("api-key-not-valid")) return "Firebase API key/config ভুল। Firebase থেকে exact config copy করে বসাতে হবে।";
  if (code.includes("invalid-credential")) return "Username/Email অথবা password ভুল।";
  if (code.includes("email-already-in-use")) return "এই username/email আগে থেকেই register করা আছে। Login করুন।";
  if (code.includes("weak-password")) return "Password কমপক্ষে 6 character দিন।";
  if (code.includes("network-request-failed")) return "Internet connection check করুন।";
  if (code.includes("operation-not-allowed")) return "Firebase Authentication-এ Email/Password enable করা হয়নি।";
  return error?.message || "কিছু একটা সমস্যা হয়েছে।";
}

function blankShopData(shopName = "") {
  return {
    shop: { name: shopName || "Mobile Shop", phone: "", address: "" },
    products: [],
    sales: [],
    purchases: [],
    expenses: [],
    customers: [],
    suppliers: [],
    updatedAt: new Date().toISOString(),
  };
}

function dashboard(data, date = today()) {
  const sales = (data.sales || []).filter((item) => item.date === date);
  const purchases = (data.purchases || []).filter((item) => item.date === date);
  const expenses = (data.expenses || []).filter((item) => item.date === date);

  const salesTotal = sales.reduce((sum, item) => sum + item.total, 0);
  const paidTotal = sales.reduce((sum, item) => sum + item.paid, 0);
  const dueTotal = (data.sales || []).reduce((sum, item) => sum + item.due, 0);
  const purchaseTotal = purchases.reduce((sum, item) => sum + item.total, 0);
  const expenseTotal = expenses.reduce((sum, item) => sum + item.amount, 0);
  const grossProfit = sales.reduce((sum, item) => sum + item.profit, 0);
  const netProfit = grossProfit - expenseTotal;
  const stockValue = (data.products || []).reduce((sum, item) => sum + item.buyPrice * item.stock, 0);

  return { salesTotal, paidTotal, dueTotal, purchaseTotal, expenseTotal, grossProfit, netProfit, stockValue };
}

function soldQtyToday(data, productId, date = today()) {
  return (data.sales || [])
    .filter((sale) => sale.date === date && sale.productId === productId)
    .reduce((sum, sale) => sum + sale.qty, 0);
}

function searchProducts(products, search) {
  const q = search.trim().toLowerCase();
  if (!q) return products || [];
  return (products || []).filter((product) =>
    `${product.name} ${product.category} ${product.model} ${product.imei}`.toLowerCase().includes(q)
  );
}

function createSale(product, qtyInput, discountInput, paidInput, paymentMethod, customerName, customerPhone) {
  const qty = num(qtyInput);
  const discount = num(discountInput);
  const paid = num(paidInput);

  if (qty <= 0) return { ok: false, error: "Quantity ঠিক করুন।" };
  if (product.stock < qty) return { ok: false, error: "Stock পর্যাপ্ত নেই।" };

  const subtotal = product.sellPrice * qty;
  const total = Math.max(subtotal - discount, 0);
  const due = Math.max(total - paid, 0);
  const profit = (product.sellPrice - product.buyPrice) * qty - discount;

  return {
    ok: true,
    sale: {
      id: id(),
      invoiceNo: `INV-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      date: today(),
      productId: product.id,
      productName: product.name,
      category: product.category,
      model: product.model,
      imei: product.imei,
      qty,
      buyPrice: product.buyPrice,
      sellPrice: product.sellPrice,
      subtotal,
      discount,
      total,
      paid,
      due,
      profit,
      paymentMethod,
      customerName: customerName || "Walk-in Customer",
      customerPhone: customerPhone || "",
      createdAt: new Date().toISOString(),
    },
  };
}

function upsertPerson(list, name, phone, dueToAdd) {
  const safeList = list || [];
  const existing = safeList.find((item) => item.phone === phone);

  if (existing) {
    return safeList.map((item) =>
      item.phone === phone
        ? { ...item, name: name || item.name, due: num(item.due) + num(dueToAdd) }
        : item
    );
  }

  return [{ id: id(), name: name || "Unknown", phone, due: num(dueToAdd) }, ...safeList];
}

export default function MobileShopPOSWebsite() {
  const [user, setUser] = useState(null);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [authMode, setAuthMode] = useState("login");
  const [authForm, setAuthForm] = useState({ shopName: "", identifier: "", password: "" });
  const [message, setMessage] = useState("");

  useEffect(() => {
    let unsubscribeShop = null;

    const unsubscribeAuth = onAuthStateChanged(auth, async (firebaseUser) => {
      if (unsubscribeShop) unsubscribeShop();

      setUser(firebaseUser);

      if (!firebaseUser) {
        setData(null);
        setLoading(false);
        return;
      }

      try {
        const shopRef = doc(db, "shops", firebaseUser.uid);
        const snap = await getDoc(shopRef);

        if (!snap.exists()) {
          await setDoc(shopRef, {
            ...blankShopData(firebaseUser.displayName || "Mobile Shop"),
            ownerUid: firebaseUser.uid,
            loginName: displayLoginName(firebaseUser.email),
            createdAt: serverTimestamp(),
          });
        }

        unsubscribeShop = onSnapshot(
          shopRef,
          (docSnap) => {
            if (docSnap.exists()) setData(docSnap.data());
            setLoading(false);
          },
          (error) => {
            setMessage(`Database error: ${error.message}`);
            setLoading(false);
          }
        );
      } catch (error) {
        setMessage(`Firebase error: ${error.message}`);
        setLoading(false);
      }
    });

    return () => {
      unsubscribeAuth();
      if (unsubscribeShop) unsubscribeShop();
    };
  }, []);

  function notice(text) {
    setMessage(text);
    window.setTimeout(() => setMessage(""), 4500);
  }

  async function register() {
    try {
      const identifier = authForm.identifier.trim();

      if (!authForm.shopName.trim()) return notice("Shop name লাগবে।");
      if (!identifier) return notice("Username অথবা email লাগবে।");
      if (authForm.password.length < 6) return notice("Password কমপক্ষে 6 character দিন।");

      const email = usernameToEmail(identifier);
      const cred = await createUserWithEmailAndPassword(auth, email, authForm.password);

      await updateProfile(cred.user, { displayName: authForm.shopName.trim() });

      await setDoc(doc(db, "shops", cred.user.uid), {
        ...blankShopData(authForm.shopName.trim()),
        ownerUid: cred.user.uid,
        loginName: displayLoginName(email),
        createdAt: serverTimestamp(),
      });

      setAuthForm({ shopName: "", identifier: "", password: "" });
      notice("Account তৈরি হয়েছে। Data এখন cloud-এ save হবে।");
    } catch (error) {
      notice(friendlyAuthError(error));
    }
  }

  async function login() {
    try {
      const identifier = authForm.identifier.trim();
      if (!identifier) return notice("Username অথবা email দিন।");

      const email = usernameToEmail(identifier);
      await signInWithEmailAndPassword(auth, email, authForm.password);

      setAuthForm({ shopName: "", identifier: "", password: "" });
      notice("Login successful.");
    } catch (error) {
      notice(friendlyAuthError(error));
    }
  }

  async function logout() {
    await signOut(auth);
  }

  async function updateCurrentData(updater) {
    if (!user || !data) return;

    const nextData = typeof updater === "function" ? updater(data) : updater;
    const cleaned = { ...nextData, updatedAt: new Date().toISOString() };

    await setDoc(doc(db, "shops", user.uid), cleaned, { merge: false });
  }

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-100 text-slate-800">
        <div className="rounded-3xl bg-white p-6 shadow-sm">Loading Mobile Shop POS...</div>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-100 p-4 text-slate-900">
        <div className="w-full max-w-md rounded-3xl bg-white p-6 shadow-sm">
          <h1 className="text-3xl font-bold">Mobile Shop POS</h1>
          <p className="mt-2 text-sm text-slate-500">
            Real cloud account. যেকোনো mobile/PC থেকে login করলে same data পাবেন।
          </p>

          {message ? (
            <div className="mt-4 rounded-2xl bg-slate-900 p-3 text-sm font-semibold text-white">
              {message}
            </div>
          ) : null}

          <div className="mt-5 flex rounded-2xl bg-slate-100 p-1">
            <button
              className={`flex-1 rounded-xl px-4 py-2 text-sm font-bold ${authMode === "login" ? "bg-white shadow" : ""}`}
              onClick={() => setAuthMode("login")}
            >
              Login
            </button>
            <button
              className={`flex-1 rounded-xl px-4 py-2 text-sm font-bold ${authMode === "register" ? "bg-white shadow" : ""}`}
              onClick={() => setAuthMode("register")}
            >
              Register
            </button>
          </div>

          <div className="mt-5 space-y-3">
            {authMode === "register" ? (
              <Field label="Shop Name">
                <Input
                  placeholder="Example: Ripon Mobile Shop"
                  value={authForm.shopName}
                  onChange={(v) => setAuthForm({ ...authForm, shopName: v })}
                />
              </Field>
            ) : null}

            <Field label="Username or Email">
              <Input
                placeholder="Example: ripon or ripon@gmail.com"
                value={authForm.identifier}
                onChange={(v) => setAuthForm({ ...authForm, identifier: v })}
              />
            </Field>

            <Field label="Password">
              <Input
                type="password"
                placeholder="Minimum 6 characters"
                value={authForm.password}
                onChange={(v) => setAuthForm({ ...authForm, password: v })}
              />
            </Field>

            <Button primary onClick={authMode === "login" ? login : register}>
              {authMode === "login" ? "Login" : "Create Account"}
            </Button>
          </div>

          <p className="mt-5 rounded-2xl bg-emerald-50 p-3 text-xs text-emerald-800">
            Firebase cloud database connected. Browser clear করলেও data থাকবে।
          </p>
        </div>
      </div>
    );
  }

  return (
    <POSApp
      user={user}
      data={data || blankShopData()}
      updateCurrentData={updateCurrentData}
      logout={logout}
      message={message}
      notice={notice}
    />
  );
}

function POSApp({ user, data, updateCurrentData, logout, message, notice }) {
  const [tab, setTab] = useState("dashboard");
  const [search, setSearch] = useState("");
  const [dateFilter, setDateFilter] = useState(today());
  const [quickSell, setQuickSell] = useState({});
  const [productForm, setProductForm] = useState({
    name: "",
    category: "Accessory",
    model: "",
    imei: "",
    buyPrice: "",
    sellPrice: "",
    stock: "",
    lowStock: "2",
  });
  const [saleForm, setSaleForm] = useState({
    productId: "",
    qty: "1",
    discount: "0",
    paid: "0",
    paymentMethod: "Cash",
    customerName: "Walk-in Customer",
    customerPhone: "",
  });
  const [purchaseForm, setPurchaseForm] = useState({
    productId: "",
    qty: "1",
    buyPrice: "",
    supplierName: "",
    supplierPhone: "",
  });
  const [expenseForm, setExpenseForm] = useState({ title: "", amount: "" });

  const report = useMemo(() => dashboard(data, dateFilter), [data, dateFilter]);
  const searchedProducts = useMemo(() => searchProducts(data.products || [], search), [data.products, search]);
  const salesByDate = (data.sales || []).filter((item) => item.date === dateFilter);
  const purchasesByDate = (data.purchases || []).filter((item) => item.date === dateFilter);
  const expensesByDate = (data.expenses || []).filter((item) => item.date === dateFilter);

  async function addProduct() {
    if (!productForm.name.trim()) return notice("Product name লাগবে।");
    if (num(productForm.buyPrice) <= 0 || num(productForm.sellPrice) <= 0) {
      return notice("Buy price এবং sell price দিতে হবে।");
    }

    const product = {
      id: id(),
      name: productForm.name.trim(),
      category: productForm.category,
      model: productForm.model.trim(),
      imei: productForm.imei.trim(),
      buyPrice: num(productForm.buyPrice),
      sellPrice: num(productForm.sellPrice),
      stock: num(productForm.stock),
      lowStock: num(productForm.lowStock),
      createdAt: today(),
    };

    await updateCurrentData((prev) => ({ ...prev, products: [product, ...(prev.products || [])] }));
    setProductForm({
      name: "",
      category: "Accessory",
      model: "",
      imei: "",
      buyPrice: "",
      sellPrice: "",
      stock: "",
      lowStock: "2",
    });
    notice("Product add হয়েছে।");
  }

  async function deleteProduct(productId) {
    if (!window.confirm("এই product delete করবেন?")) return;
    await updateCurrentData((prev) => ({
      ...prev,
      products: (prev.products || []).filter((item) => item.id !== productId),
    }));
    notice("Product deleted.");
  }

  async function makeSingleSale() {
    const product = (data.products || []).find((item) => item.id === saleForm.productId);
    if (!product) return notice("Product select করুন।");

    const result = createSale(
      product,
      saleForm.qty,
      saleForm.discount,
      saleForm.paid,
      saleForm.paymentMethod,
      saleForm.customerName,
      saleForm.customerPhone
    );

    if (!result.ok) return notice(result.error);

    await updateCurrentData((prev) => ({
      ...prev,
      products: (prev.products || []).map((item) =>
        item.id === product.id ? { ...item, stock: item.stock - result.sale.qty } : item
      ),
      sales: [result.sale, ...(prev.sales || [])],
      customers: result.sale.customerPhone
        ? upsertPerson(prev.customers || [], result.sale.customerName, result.sale.customerPhone, result.sale.due)
        : prev.customers || [],
    }));

    setSaleForm({
      productId: "",
      qty: "1",
      discount: "0",
      paid: "0",
      paymentMethod: "Cash",
      customerName: "Walk-in Customer",
      customerPhone: "",
    });

    notice(`Sale complete. ${result.sale.invoiceNo}`);
  }

  async function makeQuickSales() {
    const salesToAdd = [];
    const stockChanges = {};

    for (const product of data.products || []) {
      const row = quickSell[product.id] || {};
      const qty = num(row.qty);

      if (qty <= 0) continue;

      const result = createSale(
        product,
        qty,
        row.discount || 0,
        row.paid || product.sellPrice * qty,
        "Cash",
        "Walk-in Customer",
        ""
      );

      if (!result.ok) return notice(`${product.name}: ${result.error}`);

      salesToAdd.push(result.sale);
      stockChanges[product.id] = qty;
    }

    if (!salesToAdd.length) return notice("কমপক্ষে ১টা product-এর sell quantity দিন।");

    await updateCurrentData((prev) => ({
      ...prev,
      products: (prev.products || []).map((item) =>
        stockChanges[item.id] ? { ...item, stock: item.stock - stockChanges[item.id] } : item
      ),
      sales: [...salesToAdd, ...(prev.sales || [])],
    }));

    setQuickSell({});
    notice(`${salesToAdd.length}টা sale update হয়েছে। Stock auto কমেছে।`);
  }

  async function makePurchase() {
    const product = (data.products || []).find((item) => item.id === purchaseForm.productId);
    const qty = num(purchaseForm.qty);
    const buyPrice = num(purchaseForm.buyPrice || product?.buyPrice);

    if (!product) return notice("Product select করুন।");
    if (qty <= 0 || buyPrice <= 0) return notice("Quantity/Buy price ঠিক করুন।");

    const purchase = {
      id: id(),
      date: today(),
      productId: product.id,
      productName: product.name,
      qty,
      buyPrice,
      total: buyPrice * qty,
      supplierName: purchaseForm.supplierName,
      supplierPhone: purchaseForm.supplierPhone,
      createdAt: new Date().toISOString(),
    };

    await updateCurrentData((prev) => ({
      ...prev,
      products: (prev.products || []).map((item) =>
        item.id === product.id ? { ...item, stock: item.stock + qty, buyPrice } : item
      ),
      purchases: [purchase, ...(prev.purchases || [])],
      suppliers: purchase.supplierPhone
        ? upsertPerson(prev.suppliers || [], purchase.supplierName, purchase.supplierPhone, 0)
        : prev.suppliers || [],
    }));

    setPurchaseForm({
      productId: "",
      qty: "1",
      buyPrice: "",
      supplierName: "",
      supplierPhone: "",
    });

    notice("Purchase saved. Stock বেড়েছে।");
  }

  async function addExpense() {
    if (!expenseForm.title.trim()) return notice("Expense title লাগবে।");
    if (num(expenseForm.amount) <= 0) return notice("Expense amount ঠিক করুন।");

    const expense = {
      id: id(),
      date: today(),
      title: expenseForm.title.trim(),
      amount: num(expenseForm.amount),
      createdAt: new Date().toISOString(),
    };

    await updateCurrentData((prev) => ({ ...prev, expenses: [expense, ...(prev.expenses || [])] }));
    setExpenseForm({ title: "", amount: "" });
    notice("Expense saved.");
  }

  function exportBackup() {
    const backup = { version: 4, exportedAt: new Date().toISOString(), userEmail: user.email, data };
    const blob = new Blob([JSON.stringify(backup, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");

    a.href = url;
    a.download = `mobile-shop-cloud-backup-${today()}.json`;
    a.click();

    URL.revokeObjectURL(url);
  }

  async function importBackup(event) {
    const file = event.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const backup = JSON.parse(String(reader.result));
        await updateCurrentData({ ...blankShopData(), ...(backup.data || backup) });
        notice("Backup import হয়েছে।");
      } catch {
        notice("Backup file ঠিক না।");
      }
    };
    reader.readAsText(file);
  }

  async function resetShopData() {
    if (!window.confirm("সব product/sale/purchase/expense delete হবে। Continue?")) return;
    await updateCurrentData(blankShopData(data.shop?.name));
    notice("Shop data reset হয়েছে।");
  }

  async function updateShop(field, value) {
    await updateCurrentData((prev) => ({ ...prev, shop: { ...(prev.shop || {}), [field]: value } }));
  }

  return (
    <div className="min-h-screen bg-slate-100 text-slate-900">
      <div className="mx-auto max-w-7xl p-4 md:p-8 print:p-2">
        <header className="mb-6 rounded-3xl bg-white p-5 shadow-sm print:shadow-none">
          <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
            <div>
              <h1 className="text-3xl font-bold">📱 {data.shop?.name || "Mobile Shop"}</h1>
              <p className="text-sm text-slate-500">
                Cloud login: {displayLoginName(user.email)}
                {data.shop?.phone ? ` • ${data.shop.phone}` : ""}
                {data.shop?.address ? ` • ${data.shop.address}` : ""}
              </p>
            </div>

            <div className="flex flex-wrap gap-2 print:hidden">
              <Button onClick={exportBackup}>Export Backup</Button>

              <label className="cursor-pointer rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-semibold hover:bg-slate-50">
                Import Backup
                <input type="file" accept="application/json" className="hidden" onChange={importBackup} />
              </label>

              <Button onClick={() => window.print()}>Print</Button>
              <Button danger onClick={logout}>Logout</Button>
            </div>
          </div>
        </header>

        <nav className="mb-6 flex flex-wrap gap-2 print:hidden">
          <Tab active={tab === "dashboard"} onClick={() => setTab("dashboard")}>Dashboard</Tab>
          <Tab active={tab === "stock"} onClick={() => setTab("stock")}>Stock Search</Tab>
          <Tab active={tab === "products"} onClick={() => setTab("products")}>Products</Tab>
          <Tab active={tab === "dailySell"} onClick={() => setTab("dailySell")}>Daily Sell Update</Tab>
          <Tab active={tab === "sell"} onClick={() => setTab("sell")}>Single Sell</Tab>
          <Tab active={tab === "purchase"} onClick={() => setTab("purchase")}>Purchase</Tab>
          <Tab active={tab === "expenses"} onClick={() => setTab("expenses")}>Expenses</Tab>
          <Tab active={tab === "reports"} onClick={() => setTab("reports")}>Reports</Tab>
          <Tab active={tab === "settings"} onClick={() => setTab("settings")}>Settings</Tab>
        </nav>

        {message ? (
          <div className="mb-5 rounded-2xl bg-slate-900 p-4 text-sm font-semibold text-white print:hidden">
            {message}
          </div>
        ) : null}

        {tab === "dashboard" && (
          <div className="space-y-6">
            <DateFilter value={dateFilter} onChange={setDateFilter} />
            <Dashboard data={report} />
            <Panel title="Low Stock">
              <ProductTable
                products={(data.products || []).filter((p) => p.stock <= p.lowStock)}
                onDelete={deleteProduct}
                data={data}
              />
            </Panel>
          </div>
        )}

        {tab === "stock" && (
          <Panel title="Stock Search">
            <Field label="Search Product by Name / Model / IMEI / Barcode">
              <Input
                placeholder="Example: charger, redmi, iphone cover, IMEI"
                value={search}
                onChange={setSearch}
              />
            </Field>
            <ProductTable products={searchedProducts} onDelete={deleteProduct} data={data} showSoldToday />
          </Panel>
        )}

        {tab === "products" && (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
            <Panel title="Add Product">
              <ProductForm form={productForm} setForm={setProductForm} addProduct={addProduct} />
            </Panel>

            <div className="lg:col-span-2">
              <Panel title="Products">
                <Field label="Search Product">
                  <Input placeholder="Search product / IMEI / barcode" value={search} onChange={setSearch} />
                </Field>
                <ProductTable products={searchedProducts} onDelete={deleteProduct} data={data} showSoldToday />
              </Panel>
            </div>
          </div>
        )}

        {tab === "dailySell" && (
          <Panel title="Daily Sell Update">
            <p className="rounded-2xl bg-blue-50 p-3 text-sm text-blue-800">
              এখানে প্রতিটা product-এর পাশে শুধু আজকে কয়টা sell হলো লিখে Save চাপুন। Stock automatic কমে যাবে এবং আজকের sale report-এ add হবে।
            </p>

            <Field label="Search Product">
              <Input placeholder="Daily sell list search" value={search} onChange={setSearch} />
            </Field>

            <QuickSellTable
              products={searchedProducts}
              data={data}
              quickSell={quickSell}
              setQuickSell={setQuickSell}
            />

            <Button primary onClick={makeQuickSales}>Save Daily Sell & Update Stock</Button>
          </Panel>
        )}

        {tab === "sell" && (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
            <Panel title="Single Sell">
              <ProductSelect
                products={data.products || []}
                value={saleForm.productId}
                onChange={(v) => setSaleForm({ ...saleForm, productId: v })}
              />

              <div className="grid grid-cols-2 gap-3">
                <Field label="Quantity">
                  <Input
                    type="number"
                    placeholder="1"
                    value={saleForm.qty}
                    onChange={(v) => setSaleForm({ ...saleForm, qty: v })}
                  />
                </Field>
                <Field label="Discount">
                  <Input
                    type="number"
                    placeholder="0"
                    value={saleForm.discount}
                    onChange={(v) => setSaleForm({ ...saleForm, discount: v })}
                  />
                </Field>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <Field label="Paid Amount">
                  <Input
                    type="number"
                    placeholder="Cash received"
                    value={saleForm.paid}
                    onChange={(v) => setSaleForm({ ...saleForm, paid: v })}
                  />
                </Field>
                <Field label="Payment Method">
                  <Select
                    value={saleForm.paymentMethod}
                    onChange={(v) => setSaleForm({ ...saleForm, paymentMethod: v })}
                    options={paymentMethods}
                  />
                </Field>
              </div>

              <Field label="Customer Name">
                <Input
                  placeholder="Walk-in Customer"
                  value={saleForm.customerName}
                  onChange={(v) => setSaleForm({ ...saleForm, customerName: v })}
                />
              </Field>

              <Field label="Customer Phone">
                <Input
                  placeholder="Optional"
                  value={saleForm.customerPhone}
                  onChange={(v) => setSaleForm({ ...saleForm, customerPhone: v })}
                />
              </Field>

              <Button primary onClick={makeSingleSale}>Complete Sale</Button>
            </Panel>

            <div className="lg:col-span-2">
              <Panel title="Sales">
                <SaleTable sales={salesByDate} />
              </Panel>
            </div>
          </div>
        )}

        {tab === "purchase" && (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
            <Panel title="Purchase / Stock In">
              <ProductSelect
                products={data.products || []}
                value={purchaseForm.productId}
                onChange={(v) => setPurchaseForm({ ...purchaseForm, productId: v })}
              />

              <div className="grid grid-cols-2 gap-3">
                <Field label="Purchase Quantity">
                  <Input
                    type="number"
                    placeholder="Qty"
                    value={purchaseForm.qty}
                    onChange={(v) => setPurchaseForm({ ...purchaseForm, qty: v })}
                  />
                </Field>
                <Field label="Buy Price">
                  <Input
                    type="number"
                    placeholder="Latest buy price"
                    value={purchaseForm.buyPrice}
                    onChange={(v) => setPurchaseForm({ ...purchaseForm, buyPrice: v })}
                  />
                </Field>
              </div>

              <Field label="Supplier Name">
                <Input
                  placeholder="Supplier name"
                  value={purchaseForm.supplierName}
                  onChange={(v) => setPurchaseForm({ ...purchaseForm, supplierName: v })}
                />
              </Field>

              <Field label="Supplier Phone">
                <Input
                  placeholder="Optional"
                  value={purchaseForm.supplierPhone}
                  onChange={(v) => setPurchaseForm({ ...purchaseForm, supplierPhone: v })}
                />
              </Field>

              <Button primary onClick={makePurchase}>Save Purchase</Button>
            </Panel>

            <div className="lg:col-span-2">
              <Panel title="Purchases">
                <PurchaseTable purchases={purchasesByDate} />
              </Panel>
            </div>
          </div>
        )}

        {tab === "expenses" && (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
            <Panel title="Add Expense">
              <Field label="Expense Name">
                <Input
                  placeholder="Rent / Transport / Tea"
                  value={expenseForm.title}
                  onChange={(v) => setExpenseForm({ ...expenseForm, title: v })}
                />
              </Field>

              <Field label="Expense Amount">
                <Input
                  type="number"
                  placeholder="Amount"
                  value={expenseForm.amount}
                  onChange={(v) => setExpenseForm({ ...expenseForm, amount: v })}
                />
              </Field>

              <Button primary onClick={addExpense}>Save Expense</Button>
            </Panel>

            <div className="lg:col-span-2">
              <Panel title="Expenses">
                <ExpenseTable expenses={expensesByDate} />
              </Panel>
            </div>
          </div>
        )}

        {tab === "reports" && (
          <div className="space-y-6">
            <DateFilter value={dateFilter} onChange={setDateFilter} />
            <Dashboard data={report} />
            <Panel title="Sales Report"><SaleTable sales={salesByDate} /></Panel>
            <Panel title="Purchase Report"><PurchaseTable purchases={purchasesByDate} /></Panel>
            <Panel title="Expense Report"><ExpenseTable expenses={expensesByDate} /></Panel>
          </div>
        )}

        {tab === "settings" && (
          <Panel title="Settings">
            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
              <Field label="Shop Name">
                <Input
                  placeholder="Shop name"
                  value={data.shop?.name || ""}
                  onChange={(v) => updateShop("name", v)}
                />
              </Field>

              <Field label="Shop Phone">
                <Input
                  placeholder="Shop phone"
                  value={data.shop?.phone || ""}
                  onChange={(v) => updateShop("phone", v)}
                />
              </Field>

              <Field label="Shop Address">
                <Input
                  placeholder="Shop address"
                  value={data.shop?.address || ""}
                  onChange={(v) => updateShop("address", v)}
                />
              </Field>
            </div>

            <div className="flex flex-wrap gap-2 pt-2">
              <Button onClick={exportBackup}>Download Backup</Button>
              <Button danger onClick={resetShopData}>Reset Shop Data</Button>
            </div>

            <p className="rounded-2xl bg-emerald-50 p-3 text-sm text-emerald-800">
              Data Firebase cloud database-এ save হচ্ছে। যেকোনো device থেকে same account login করলে same data পাবেন।
            </p>
          </Panel>
        )}
      </div>
    </div>
  );
}

function ProductForm({ form, setForm, addProduct }) {
  return (
    <>
      <Field label="Product Name">
        <Input
          placeholder="Example: Samsung Charger"
          value={form.name}
          onChange={(v) => setForm({ ...form, name: v })}
        />
      </Field>

      <Field label="Category">
        <Select
          value={form.category}
          onChange={(v) => setForm({ ...form, category: v })}
          options={categories}
        />
      </Field>

      <Field label="Model / Variant">
        <Input
          placeholder="Example: 25W Type-C / 8-256"
          value={form.model}
          onChange={(v) => setForm({ ...form, model: v })}
        />
      </Field>

      <Field label="IMEI / Serial / Barcode">
        <Input
          placeholder="Optional, but useful for phone/barcode"
          value={form.imei}
          onChange={(v) => setForm({ ...form, imei: v })}
        />
      </Field>

      <div className="grid grid-cols-2 gap-3">
        <Field label="Buy Price">
          <Input
            type="number"
            placeholder="Purchase price"
            value={form.buyPrice}
            onChange={(v) => setForm({ ...form, buyPrice: v })}
          />
        </Field>

        <Field label="Sell Price">
          <Input
            type="number"
            placeholder="Selling price"
            value={form.sellPrice}
            onChange={(v) => setForm({ ...form, sellPrice: v })}
          />
        </Field>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <Field label="Opening Stock">
          <Input
            type="number"
            placeholder="Current stock"
            value={form.stock}
            onChange={(v) => setForm({ ...form, stock: v })}
          />
        </Field>

        <Field label="Low Stock Alert">
          <Input
            type="number"
            placeholder="Example: 2"
            value={form.lowStock}
            onChange={(v) => setForm({ ...form, lowStock: v })}
          />
        </Field>
      </div>

      <Button primary onClick={addProduct}>Save Product</Button>
    </>
  );
}

function QuickSellTable({ products, data, quickSell, setQuickSell }) {
  if (!products.length) return <p className="text-sm text-slate-500">No product found.</p>;

  function setRow(productId, field, value) {
    setQuickSell((prev) => ({ ...prev, [productId]: { ...(prev[productId] || {}), [field]: value } }));
  }

  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b text-left text-slate-500">
            <th className="py-3 pr-4">Product</th>
            <th className="pr-4">Current Stock</th>
            <th className="pr-4">Sold Today</th>
            <th className="pr-4">Today Sell Qty</th>
            <th className="pr-4">Discount</th>
            <th className="pr-4">Paid</th>
            <th>Auto Total</th>
          </tr>
        </thead>

        <tbody>
          {products.map((p) => {
            const row = quickSell[p.id] || {};
            const qty = num(row.qty);
            const discount = num(row.discount);
            const autoTotal = Math.max(p.sellPrice * qty - discount, 0);

            return (
              <tr key={p.id} className="border-b last:border-0">
                <td className="py-3 pr-4 font-semibold">
                  <div>{p.name}</div>
                  <div className="text-xs font-normal text-slate-500">
                    {p.model || p.category} • Sell {taka(p.sellPrice)}
                  </div>
                </td>

                <td className="pr-4 font-bold">{p.stock}</td>
                <td className="pr-4">{soldQtyToday(data, p.id)}</td>

                <td className="pr-4">
                  <input
                    type="number"
                    min="0"
                    className="w-28 rounded-xl border border-slate-300 px-3 py-2"
                    placeholder="0"
                    value={row.qty || ""}
                    onChange={(e) => setRow(p.id, "qty", e.target.value)}
                  />
                </td>

                <td className="pr-4">
                  <input
                    type="number"
                    min="0"
                    className="w-28 rounded-xl border border-slate-300 px-3 py-2"
                    placeholder="0"
                    value={row.discount || ""}
                    onChange={(e) => setRow(p.id, "discount", e.target.value)}
                  />
                </td>

                <td className="pr-4">
                  <input
                    type="number"
                    min="0"
                    className="w-28 rounded-xl border border-slate-300 px-3 py-2"
                    placeholder={String(autoTotal)}
                    value={row.paid || ""}
                    onChange={(e) => setRow(p.id, "paid", e.target.value)}
                  />
                </td>

                <td>{taka(autoTotal)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function Dashboard({ data }) {
  return (
    <div className="grid grid-cols-1 gap-4 md:grid-cols-4">
      <Card title="Sales" value={data.salesTotal} icon="🛒" />
      <Card title="Cash In" value={data.paidTotal} icon="💵" />
      <Card title="Due" value={data.dueTotal} icon="🧾" />
      <Card title="Purchase" value={data.purchaseTotal} icon="📦" />
      <Card title="Expense" value={data.expenseTotal} icon="💸" />
      <Card title="Gross Profit" value={data.grossProfit} icon="💰" />
      <Card title="Net Profit" value={data.netProfit} icon="📈" />
      <Card title="Stock Value" value={data.stockValue} icon="🏪" />
    </div>
  );
}

function Card({ title, value, icon }) {
  return (
    <div className="rounded-2xl bg-white p-5 shadow-sm print:shadow-none">
      <div className="flex items-center justify-between">
        <div>
          <p className="text-sm text-slate-500">{title}</p>
          <h3 className="mt-1 text-2xl font-bold">{taka(value)}</h3>
        </div>
        <div className="text-3xl">{icon}</div>
      </div>
    </div>
  );
}

function DateFilter({ value, onChange }) {
  return (
    <div className="flex flex-col gap-2 rounded-2xl bg-white p-4 shadow-sm md:flex-row md:items-center md:justify-between print:shadow-none">
      <div>
        <p className="font-bold">Report Date</p>
        <p className="text-sm text-slate-500">Daily report date select করুন।</p>
      </div>

      <input
        type="date"
        className="rounded-xl border border-slate-300 px-3 py-2 text-sm"
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  );
}

function Panel({ title, children }) {
  return (
    <section className="rounded-3xl bg-white p-5 shadow-sm print:shadow-none">
      <h2 className="mb-4 text-xl font-bold">{title}</h2>
      <div className="space-y-4">{children}</div>
    </section>
  );
}

function Field({ label, children }) {
  return (
    <label className="block">
      <span className="mb-1 block text-sm font-semibold text-slate-700">{label}</span>
      {children}
    </label>
  );
}

function Input({ value, onChange, placeholder, type = "text" }) {
  return (
    <input
      type={type}
      className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-slate-700"
      placeholder={placeholder}
      value={value}
      onChange={(event) => onChange(event.target.value)}
    />
  );
}

function Select({ value, onChange, options }) {
  return (
    <select
      className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-slate-700"
      value={value}
      onChange={(event) => onChange(event.target.value)}
    >
      {options.map((option) => (
        <option key={option} value={option}>{option}</option>
      ))}
    </select>
  );
}

function ProductSelect({ products, value, onChange }) {
  return (
    <Field label="Select Product">
      <select
        className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-slate-700"
        value={value}
        onChange={(event) => onChange(event.target.value)}
      >
        <option value="">Select product</option>
        {products.map((product) => (
          <option key={product.id} value={product.id}>
            {product.name} — Stock {product.stock} — {taka(product.sellPrice)}
          </option>
        ))}
      </select>
    </Field>
  );
}

function Button({ children, onClick, primary = false, danger = false }) {
  let className = "rounded-xl border px-4 py-2 text-sm font-semibold transition print:hidden ";

  if (primary) className += "border-slate-900 bg-slate-900 text-white hover:bg-slate-700";
  else if (danger) className += "border-red-200 bg-red-50 text-red-700 hover:bg-red-100";
  else className += "border-slate-300 bg-white text-slate-800 hover:bg-slate-50";

  return (
    <button type="button" className={className} onClick={onClick}>
      {children}
    </button>
  );
}

function Tab({ active, children, onClick }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`rounded-xl px-4 py-2 text-sm font-semibold transition ${
        active ? "bg-slate-900 text-white" : "bg-white text-slate-700 hover:bg-slate-50"
      }`}
    >
      {children}
    </button>
  );
}

function ProductTable({ products, onDelete, data, showSoldToday = false }) {
  if (!products.length) return <p className="text-sm text-slate-500">No product found.</p>;

  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b text-left text-slate-500">
            <th className="py-3 pr-4">Product</th>
            <th className="pr-4">Category</th>
            <th className="pr-4">Model</th>
            <th className="pr-4">IMEI/Barcode</th>
            <th className="pr-4">Buy</th>
            <th className="pr-4">Sell</th>
            <th className="pr-4">Stock</th>
            {showSoldToday && <th className="pr-4">Sold Today</th>}
            <th className="pr-4">Status</th>
            <th className="print:hidden">Action</th>
          </tr>
        </thead>

        <tbody>
          {products.map((p) => (
            <tr key={p.id} className="border-b last:border-0">
              <td className="py-3 pr-4 font-semibold">{p.name}</td>
              <td className="pr-4">{p.category}</td>
              <td className="pr-4">{p.model || "-"}</td>
              <td className="pr-4">{p.imei || "-"}</td>
              <td className="pr-4">{taka(p.buyPrice)}</td>
              <td className="pr-4">{taka(p.sellPrice)}</td>
              <td className="pr-4 font-bold">{p.stock}</td>
              {showSoldToday && <td className="pr-4 font-semibold">{soldQtyToday(data, p.id)}</td>}
              <td className="pr-4">{p.stock <= 0 ? "Out" : p.stock <= p.lowStock ? "Low" : "Available"}</td>
              <td className="print:hidden">
                <Button danger onClick={() => onDelete(p.id)}>Delete</Button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function SaleTable({ sales }) {
  if (!sales.length) return <p className="text-sm text-slate-500">No sales found.</p>;

  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b text-left text-slate-500">
            <th className="py-3 pr-4">Invoice</th>
            <th className="pr-4">Product</th>
            <th className="pr-4">Customer</th>
            <th className="pr-4">Qty</th>
            <th className="pr-4">Total</th>
            <th className="pr-4">Paid</th>
            <th className="pr-4">Due</th>
            <th>Profit</th>
          </tr>
        </thead>

        <tbody>
          {sales.map((s) => (
            <tr key={s.id} className="border-b last:border-0">
              <td className="py-3 pr-4 font-semibold">{s.invoiceNo}</td>
              <td className="pr-4">{s.productName}</td>
              <td className="pr-4">{s.customerName}</td>
              <td className="pr-4">{s.qty}</td>
              <td className="pr-4">{taka(s.total)}</td>
              <td className="pr-4">{taka(s.paid)}</td>
              <td className="pr-4">{taka(s.due)}</td>
              <td>{taka(s.profit)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function PurchaseTable({ purchases }) {
  if (!purchases.length) return <p className="text-sm text-slate-500">No purchase found.</p>;

  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b text-left text-slate-500">
            <th className="py-3 pr-4">Product</th>
            <th className="pr-4">Supplier</th>
            <th className="pr-4">Qty</th>
            <th className="pr-4">Buy Price</th>
            <th>Total</th>
          </tr>
        </thead>

        <tbody>
          {purchases.map((p) => (
            <tr key={p.id} className="border-b last:border-0">
              <td className="py-3 pr-4 font-semibold">{p.productName}</td>
              <td className="pr-4">{p.supplierName || "-"}</td>
              <td className="pr-4">{p.qty}</td>
              <td className="pr-4">{taka(p.buyPrice)}</td>
              <td>{taka(p.total)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function ExpenseTable({ expenses }) {
  if (!expenses.length) return <p className="text-sm text-slate-500">No expense found.</p>;

  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b text-left text-slate-500">
            <th className="py-3 pr-4">Title</th>
            <th>Amount</th>
          </tr>
        </thead>

        <tbody>
          {expenses.map((e) => (
            <tr key={e.id} className="border-b last:border-0">
              <td className="py-3 pr-4 font-semibold">{e.title}</td>
              <td>{taka(e.amount)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}