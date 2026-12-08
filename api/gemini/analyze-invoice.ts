import { GoogleGenAI, Type } from '@google/genai';

function applyCorsHeaders(req: any, res: any) {
  const origin = req?.headers?.origin;
  if (origin) {
    const extraAllowed = (process.env.ALLOWED_ORIGIN || '')
      .split(',')
      .map((o: string) => o.trim())
      .filter(Boolean);
    const isAllowed =
      extraAllowed.includes(origin) ||
      /^https?:\/\/([a-z0-9-]+\.)*wingico\.com(:\d+)?$/i.test(origin) ||
      /^https:\/\/[a-z0-9-]+\.run\.app$/i.test(origin) ||
      /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin);
    if (isAllowed) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    }
  }
}

async function generateWithFallback(
  aiClient: GoogleGenAI,
  contents: any[],
  config: any
) {
  const modelsToTry = ['gemini-4-hydrogen', 'gemini-3.1-flash-lite'];
  let lastError: any = null;

  for (const modelName of modelsToTry) {
    try {
      const safeConfig = config ? { ...config } : undefined;
      if (safeConfig && modelName.startsWith('gemini-4-hydrogen')) {
        delete safeConfig.temperature;
        delete safeConfig.topP;
        delete safeConfig.topK;
      }
      return await aiClient.models.generateContent({
        model: modelName,
        contents,
        ...(safeConfig ? { config: safeConfig } : {}),
      });
    } catch (err: any) {
      lastError = err;
      const msg = String(err?.message || err);
      if (msg.includes('RESOURCE_EXHAUSTED') || msg.includes('429') || msg.includes('credits are depleted')) {
        break;
      }
    }
  }
  throw lastError;
}

export default async function handler(req: any, res: any) {
  applyCorsHeaders(req, res);
  res.setHeader('Content-Type', 'application/json; charset=utf-8');

  if (req.method === 'OPTIONS') {
    return res.status(204).end();
  }

  if (req.method !== 'POST') {
    return res.status(405).json({
      success: false,
      error: 'Method not allowed. Use POST.',
    });
  }

  try {
    const geminiKey = (process.env.GEMINI_API_KEY || '').trim();
    if (!geminiKey) {
      return res.status(503).json({
        success: false,
        code: 'MISSING_API_KEY',
        error: 'Gemini API Key is not configured on the deployment environment (GEMINI_API_KEY).',
      });
    }

    const body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body || {};
    const { image, mimeType: requestedMimeType } = body;

    if (!image || typeof image !== 'string') {
      return res.status(400).json({
        success: false,
        error: 'No invoice image or PDF data provided.',
      });
    }

    let base64Data = image.trim();
    let mimeType =
      typeof requestedMimeType === 'string' && requestedMimeType.trim()
        ? requestedMimeType.trim().toLowerCase()
        : 'image/jpeg';

    const dataUrlMatch = base64Data.match(/^data:([^;,]+)(?:;[^,]*)?,(.*)$/s);
    if (dataUrlMatch) {
      if (dataUrlMatch[1]) mimeType = dataUrlMatch[1].trim().toLowerCase();
      base64Data = dataUrlMatch[2].trim();
    }
    if (mimeType === 'image/jpg') mimeType = 'image/jpeg';
    if (!mimeType || mimeType === 'application/octet-stream') {
      mimeType = 'image/jpeg';
    }

    const ai = new GoogleGenAI({
      apiKey: geminiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });

    const prompt = `Analyze this consumable purchase receipt or invoice carefully (may be in English, Arabic, or bilingual).
Extract the transaction details, purchase details, tax information, and price breakdowns.
The output MUST be a valid JSON object matching the specified schema.

Follow this exact financial breakdown structure:
1. price: Unit price of the item EXCLUDING VAT (pre-tax / net unit price). If the receipt displays gross unit price, compute unit price excl. VAT (price = totalAmount / quantity).
2. quantity: Quantity of items purchased. Extract with decimal precision (up to 3 decimal places) for fuel or bulk items (e.g., 26.590 liters of fuel). If quantity is not clearly visible, default to 1.
3. totalAmount: Total amount EXCLUDING VAT (net subtotal before tax). If only gross total is available with 5% VAT and VAT is shown or included, totalAmount = gross - vatAmount (or gross / 1.05).
4. vatAmount: The explicit VAT tax amount on the invoice/receipt (e.g., 5% UAE VAT). If the invoice indicates 0% VAT, tax-exempt, or no tax is listed, set to 0.
5. totalPrice: The final total price INCLUDING VAT (the gross total amount paid by the customer). totalPrice = totalAmount + vatAmount.

If there are multiple products/items, choose the primary/most expensive item or summarize the major supply items concisely in productName.
Identify the vendor's Tax Registration Number (TRN) - this is a 15-digit tax identifier in the UAE, often prefixed with TRN, Tax Reg No, or الرقم الضريبي. Return digits only (or empty string if absent).
Predict category strictly from: 'Cleaning Supplies', 'PPE & Safety', 'Equipment Maintenance', 'Fuel', 'Vehicle Care', 'Office Supplies', 'Others'.
Ensure purchaseDate is in YYYY-MM-DD format (or empty string if illegible).`;

    const response = await generateWithFallback(
      ai,
      [
        {
          parts: [
            {
              inlineData: {
                data: base64Data,
                mimeType,
              },
            },
            { text: prompt },
          ],
        },
      ],
      {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            productName: { type: Type.STRING },
            vendor: { type: Type.STRING },
            vendorTaxNumber: { type: Type.STRING },
            quantity: { type: Type.NUMBER },
            price: { type: Type.NUMBER },
            totalAmount: { type: Type.NUMBER },
            vatAmount: { type: Type.NUMBER },
            totalPrice: { type: Type.NUMBER },
            category: { type: Type.STRING },
            purchaseDate: { type: Type.STRING },
          },
          required: [
            'productName',
            'vendor',
            'vendorTaxNumber',
            'quantity',
            'price',
            'totalAmount',
            'vatAmount',
            'totalPrice',
            'category',
            'purchaseDate',
          ],
        },
      }
    );

    const resultText = response.text;
    if (!resultText) {
      throw new Error('Empty response from Gemini API.');
    }

    const cleanedJson = resultText
      .trim()
      .replace(/^```json\s*/i, '')
      .replace(/^```\s*/i, '')
      .replace(/\s*```$/, '');

    const raw = JSON.parse(cleanedJson);

    const parseNum = (v: unknown): number => {
      if (typeof v === 'number' && Number.isFinite(v)) return v;
      if (typeof v === 'string') {
        const parsed = parseFloat(v.replace(/[^0-9.-]/g, ''));
        if (Number.isFinite(parsed)) return parsed;
      }
      return 0;
    };

    const allowedCategories = [
      'Cleaning Supplies',
      'PPE & Safety',
      'Equipment Maintenance',
      'Fuel',
      'Vehicle Care',
      'Office Supplies',
      'Others',
    ];
    const matchedCategory =
      allowedCategories.find((c) => c.toLowerCase() === String(raw.category || '').trim().toLowerCase()) ||
      'Others';

    let normalizedDate = String(raw.purchaseDate || '').trim();
    const dmyMatch = normalizedDate.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/);
    if (dmyMatch) {
      normalizedDate = `${dmyMatch[3]}-${dmyMatch[2].padStart(2, '0')}-${dmyMatch[1].padStart(2, '0')}`;
    } else if (/^\d{4}-\d{2}-\d{2}T/.test(normalizedDate)) {
      normalizedDate = normalizedDate.slice(0, 10);
    } else if (!/^\d{4}-\d{2}-\d{2}$/.test(normalizedDate)) {
      normalizedDate = '';
    }

    const quantityRaw = parseNum(raw.quantity);
    const quantity = quantityRaw > 0 ? parseFloat(quantityRaw.toFixed(3)) : 1;
    let price = Math.max(0, parseFloat(parseNum(raw.price).toFixed(2)));
    const vatAmount = Math.max(0, parseFloat(parseNum(raw.vatAmount).toFixed(2)));
    let totalAmount = Math.max(0, parseFloat(parseNum(raw.totalAmount).toFixed(2)));
    let totalPrice = Math.max(0, parseFloat(parseNum(raw.totalPrice).toFixed(2)));

    if (totalAmount === 0 && totalPrice > 0) {
      totalAmount = Math.max(0, parseFloat((totalPrice - vatAmount).toFixed(2)));
    }
    if (totalAmount === 0 && price > 0) {
      totalAmount = parseFloat((price * quantity).toFixed(2));
    }
    if (price === 0 && totalAmount > 0) {
      price = parseFloat((totalAmount / quantity).toFixed(2));
    }
    if (totalPrice === 0 && totalAmount > 0) {
      totalPrice = parseFloat((totalAmount + vatAmount).toFixed(2));
    }

    return res.status(200).json({
      success: true,
      details: {
        productName: String(raw.productName || '').trim(),
        vendor: String(raw.vendor || '').trim(),
        vendorTaxNumber: String(raw.vendorTaxNumber || '').replace(/\D/g, '').slice(0, 15),
        quantity,
        price,
        totalAmount,
        vatAmount,
        totalPrice,
        category: matchedCategory,
        purchaseDate: normalizedDate,
      },
    });
  } catch (error: any) {
    const rawMsg = String(error?.message || error || 'Unknown invoice analysis error');
    let cleanMsg = rawMsg;
    try {
      const parsedErr = JSON.parse(rawMsg);
      if (parsedErr?.error?.message) {
        cleanMsg = String(parsedErr.error.message).trim();
      }
    } catch (_) {}

    const isQuotaOrBilling = /RESOURCE_EXHAUSTED|credits are depleted|429|402/i.test(rawMsg);
    if (isQuotaOrBilling) {
      cleanMsg =
        'Gemini AI credits/quota are depleted on the API project. Please top up billing in AI Studio (ai.studio/projects) to re-enable automatic invoice scanning, or fill the fields manually.';
    }

    return res.status(isQuotaOrBilling ? 429 : 500).json({
      success: false,
      code: isQuotaOrBilling ? 'QUOTA_EXHAUSTED' : 'ANALYSIS_FAILED',
      error: cleanMsg,
    });
  }
}
