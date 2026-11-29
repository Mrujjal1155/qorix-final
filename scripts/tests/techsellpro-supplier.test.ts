import { afterEach, expect, mock, test } from "bun:test";
import {
  supplierBalance,
  supplierDeliveryType,
  supplierOrder,
  supplierPing,
  supplierProducts,
  supplierSupportsWebhooks,
} from "../../src/lib/suppliers/api.server";

const originalFetch = globalThis.fetch;
const supplier = {
  id: "techsellpro-test",
  key: "techsellpro",
  name: "TechSell Pro",
  base_url: "https://bot.techsellpro.com/api_v1.php",
  api_key: "fixture-not-a-real-key",
  cost_conversion_rate: 100,
};

afterEach(() => {
  globalThis.fetch = originalFetch;
});

test("balance and ping use the documented action URL and X-API-KEY without a Bearer fallback", async () => {
  const fetchMock = mock(async () => Response.json({
    status: "success",
    balance: 500,
    credit_limit: 1000,
    credit_used: 200,
    credit_available: 800,
  }));
  globalThis.fetch = fetchMock as unknown as typeof fetch;

  expect(await supplierBalance(supplier)).toEqual({ balance: 500, currency: "INR" });
  expect(await supplierPing(supplier)).toEqual({ ok: true, status: "success" });
  expect(supplierSupportsWebhooks(supplier)).toBe(false);
  expect(fetchMock).toHaveBeenCalledTimes(2);
  for (const [url, init] of fetchMock.mock.calls) {
    expect(String(url)).toBe("https://bot.techsellpro.com/api_v1.php?action=balance");
    const headers = new Headers(init?.headers);
    expect(headers.get("X-API-KEY")).toBe(supplier.api_key);
    expect(headers.get("Authorization")).toBeNull();
    expect(init?.redirect).toBe("manual");
  }
});

test("catalogue converts INR costs at 100 INR per USD while preserving stock and the raw INR payload", async () => {
  const fetchMock = mock(async () => Response.json({
    status: "success",
    products: [
      { code: "prime:1_month", type: "prime", name: "Prime 1 Month", price: 20, stock: 12, duration_days: 30 },
      { code: "other:25", type: "other", name: "Other Plan", price: 18, currency: "INR", stock: 4 },
      { code: "act:5", type: "activation", name: "Product — Plan", price: 25, needs: "mobiles" },
    ],
  }));
  globalThis.fetch = fetchMock as unknown as typeof fetch;

  const rows = await supplierProducts(supplier);
  expect(String(fetchMock.mock.calls[0]?.[0])).toBe("https://bot.techsellpro.com/api_v1.php?action=products");
  expect(rows.map((row) => row.external_id)).toEqual(["prime:1_month", "other:25", "act:5"]);
  expect(rows.map((row) => row.cost_price)).toEqual([0.2, 0.18, 0.25]);
  expect(rows.map((row) => row.stock)).toEqual([12, 4, 0]);
  expect(rows.map((row) => row.currency)).toEqual(["USD", "USD", "USD"]);
  expect(rows.map((row) => row.raw.price)).toEqual([20, 18, 25]);
  expect(rows.map((row) => supplierDeliveryType(row.raw))).toEqual(["auto", "auto", "manual"]);
  expect(rows[2]?.raw.api_orderable).toBe(false);
});

test("catalogue import fails closed before any request when the INR-per-USD rate is missing", async () => {
  const fetchMock = mock(async () => Response.json({ status: "success", products: [] }));
  globalThis.fetch = fetchMock as unknown as typeof fetch;
  await expect(supplierProducts({ ...supplier, cost_conversion_rate: null })).rejects.toThrow("INR-per-USD");
  expect(fetchMock).not.toHaveBeenCalled();
});

test("malformed catalogue fails closed instead of treating every product as sold out", async () => {
  globalThis.fetch = mock(async () => Response.json({ status: "success" })) as unknown as typeof fetch;
  await expect(supplierProducts(supplier)).rejects.toThrow("catalogue");
});

test("orders use product_code and the exact stable request_id, then retain order_code and accounts", async () => {
  const fetchMock = mock(async () => Response.json({
    status: "success",
    order: {
      request_id: "ORD-1001",
      order_code: "PR-XXXX",
      quantity: 2,
      amount: 40,
      payment_method: "Wallet",
      accounts: [
        { email: "first@example.test", password: "first-password" },
        { email: "second@example.test", password: "second-password" },
      ],
    },
  }));
  globalThis.fetch = fetchMock as unknown as typeof fetch;

  expect(await supplierOrder(supplier, "prime:1_month", 2, "ORD-1001")).toEqual({
    code: "PR-XXXX",
    items: [
      "Email: first@example.test\nPassword: first-password",
      "Email: second@example.test\nPassword: second-password",
    ],
  });
  expect(fetchMock).toHaveBeenCalledTimes(1);
  const [url, init] = fetchMock.mock.calls[0] ?? [];
  expect(String(url)).toBe("https://bot.techsellpro.com/api_v1.php?action=order");
  expect(JSON.parse(String(init?.body))).toEqual({
    action: "order",
    product_code: "prime:1_month",
    quantity: 2,
    request_id: "ORD-1001",
  });
  expect(new Headers(init?.headers).get("X-API-KEY")).toBe(supplier.api_key);
});

test("processing orders are read back by request_id without a second purchase", async () => {
  const requests: { url: string; method: string }[] = [];
  globalThis.fetch = (async (input: any, init: RequestInit = {}) => {
    const url = String(input);
    requests.push({ url, method: init.method ?? "GET" });
    if (init.method === "POST") {
      return Response.json({ status: "success", order: { request_id: "ORD-1002", order_code: "PR-PENDING", status: "processing" } });
    }
    return Response.json({
      status: "success",
      order: {
        request_id: "ORD-1002",
        order_code: "PR-PENDING",
        status: "completed",
        accounts: [{ email: "delivered@example.test", password: "delivered-password" }],
      },
    });
  }) as typeof fetch;

  expect(await supplierOrder(supplier, "prime:1_month", 1, "ORD-1002", { oneShot: true })).toEqual({
    code: "PR-PENDING",
    items: ["Email: delivered@example.test\nPassword: delivered-password"],
  });
  expect(requests).toEqual([
    { url: "https://bot.techsellpro.com/api_v1.php?action=order", method: "POST" },
    { url: "https://bot.techsellpro.com/api_v1.php?action=order_status&request_id=ORD-1002", method: "GET" },
  ]);
});

test("an HTTP in_progress reply uses status readback instead of another purchase", async () => {
  const requests: { url: string; method: string }[] = [];
  globalThis.fetch = (async (input: any, init: RequestInit = {}) => {
    const url = String(input);
    requests.push({ url, method: init.method ?? "GET" });
    if (init.method === "POST") {
      return Response.json({ status: "error", error: "in_progress" }, { status: 409 });
    }
    return Response.json({
      status: "success",
      order: {
        request_id: "ORD-1004",
        order_code: "PR-EXISTING",
        status: "completed",
        accounts: ["EXISTING-DELIVERY"],
      },
    });
  }) as typeof fetch;

  expect(await supplierOrder(supplier, "prime:1_month", 1, "ORD-1004", { oneShot: true })).toEqual({
    code: "PR-EXISTING",
    items: ["EXISTING-DELIVERY"],
  });
  expect(requests).toEqual([
    { url: "https://bot.techsellpro.com/api_v1.php?action=order", method: "POST" },
    { url: "https://bot.techsellpro.com/api_v1.php?action=order_status&request_id=ORD-1004", method: "GET" },
  ]);
});

test("uncertain transport failure never retries or creates another order", async () => {
  const fetchMock = mock(async () => { throw new Error("fixture timeout"); });
  globalThis.fetch = fetchMock as unknown as typeof fetch;
  await expect(supplierOrder(supplier, "prime:1_month", 1, "ORD-1003")).rejects.toThrow("fixture timeout");
  expect(fetchMock).toHaveBeenCalledTimes(1);
});

test("a changed or insecure host never receives the supplier key", async () => {
  const fetchMock = mock(async () => Response.json({ status: "success", balance: 1 }));
  globalThis.fetch = fetchMock as unknown as typeof fetch;
  for (const base_url of [
    "https://untrusted.example/api_v1.php",
    "http://bot.techsellpro.com/api_v1.php",
    "https://bot.techsellpro.com.evil.example/api_v1.php",
    "https://bot.techsellpro.com/api_v1.php?key=redirect",
  ]) {
    await expect(supplierBalance({ ...supplier, base_url })).rejects.toThrow("Unsupported TechSell Pro API address");
  }
  expect(fetchMock).not.toHaveBeenCalled();
});
