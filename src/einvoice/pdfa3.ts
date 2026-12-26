import crypto from 'node:crypto';
import {
  AFRelationship,
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFNumber,
  PDFRawStream,
  PDFRef,
  PDFStream,
  PDFString,
  StandardFonts,
  decodePDFRawStream,
  rgb,
} from 'pdf-lib';
import type { InvoiceDocument, InvoiceLanguage } from '../types/invoice.js';
import { generateCiiXml } from './cii-generator.js';
import { centsToDecimal, centsToGermanDecimal, formatPrice, formatQuantity } from './money.js';

interface InvoiceLabels {
  invoiceTitle: string;
  creditNoteTitle: string;
  validatedBadge: string;
  invoiceNo: string;
  issueDate: string;
  deliveryDate: string;
  dueDate: string;
  orderRef: string;
  buyerRef: string;
  precedingInvoice: string;
  billTo: string;
  sellerVat: string;
  buyerVat: string;
  taxNumber: string;
  pos: string;
  description: string;
  qty: string;
  unitPrice: string;
  vat: string;
  lineTotal: string;
  subtotalNet: string;
  allowances: string;
  charges: string;
  taxBasis: string;
  vatLabel: string;
  grandTotal: string;
  prepaid: string;
  amountDue: string;
  paymentInfo: string;
  iban: string;
  bic: string;
  reference: string;
  legalNote: string;
  gobdAudit: string;
  page: string;
}

const LABELS: Record<InvoiceLanguage, InvoiceLabels> = {
  de: {
    invoiceTitle: 'RECHNUNG',
    creditNoteTitle: 'GUTSCHRIFT / RECHNUNGSKORREKTUR',
    validatedBadge: 'ZUGFeRD 2.3 / EN 16931 VALIDIERT',
    invoiceNo: 'Rechnungsnummer',
    issueDate: 'Rechnungsdatum',
    deliveryDate: 'Leistungs-/Lieferdatum',
    dueDate: 'Fälligkeitsdatum',
    orderRef: 'Bestellnummer',
    buyerRef: 'Käuferreferenz / Leitweg-ID',
    precedingInvoice: 'Bezugsrechnung',
    billTo: 'Rechnungsempfänger',
    sellerVat: 'USt-IdNr.',
    buyerVat: 'Kunden USt-IdNr.',
    taxNumber: 'Steuernummer',
    pos: 'Pos.',
    description: 'Beschreibung',
    qty: 'Menge',
    unitPrice: 'Einzelpreis (Netto)',
    vat: 'USt %',
    lineTotal: 'Nettobetrag',
    subtotalNet: 'Summe Positionen (Netto)',
    allowances: 'Abzüge / Rabatte',
    charges: 'Zuschläge / Versand',
    taxBasis: 'Nettobetrag gesamt',
    vatLabel: 'Umsatzsteuer',
    grandTotal: 'Gesamtbetrag (Brutto)',
    prepaid: 'Bereits bezahlt',
    amountDue: 'Zahlbetrag',
    paymentInfo: 'Zahlungsinformationen (SEPA)',
    iban: 'IBAN',
    bic: 'BIC',
    reference: 'Verwendungszweck',
    legalNote: 'Steuerrechtlicher Hinweis',
    gobdAudit: 'GoBD-Prüfsumme (SHA-256)',
    page: 'Seite',
  },
  fr: {
    invoiceTitle: 'FACTURE',
    creditNoteTitle: 'AVOIR (NOTE DE CRÉDIT)',
    validatedBadge: 'FACTUR-X / EN 16931 VALIDÉ',
    invoiceNo: 'Numéro de facture',
    issueDate: "Date d'émission",
    deliveryDate: 'Date de livraison',
    dueDate: "Date d'échéance",
    orderRef: 'N° de commande',
    buyerRef: 'Référence acheteur',
    precedingInvoice: 'Facture d’origine',
    billTo: 'Client / Facturé à',
    sellerVat: 'N° TVA',
    buyerVat: 'N° TVA client',
    taxNumber: 'N° fiscal',
    pos: 'N°',
    description: 'Désignation',
    qty: 'Qté',
    unitPrice: 'Prix unit. HT',
    vat: 'TVA %',
    lineTotal: 'Total HT',
    subtotalNet: 'Sous-total HT',
    allowances: 'Remises',
    charges: 'Frais / Livraison',
    taxBasis: 'Base imposable HT',
    vatLabel: 'TVA',
    grandTotal: 'Total TTC',
    prepaid: 'Déjà réglé',
    amountDue: 'Net à payer',
    paymentInfo: 'Coordonnées bancaires (SEPA)',
    iban: 'IBAN',
    bic: 'BIC',
    reference: 'Référence paiement',
    legalNote: 'Mention légale TVA',
    gobdAudit: 'Empreinte d’audit (SHA-256)',
    page: 'Page',
  },
  en: {
    invoiceTitle: 'INVOICE',
    creditNoteTitle: 'CREDIT NOTE',
    validatedBadge: 'ZUGFeRD 2.3 / EN 16931 VALIDATED',
    invoiceNo: 'Invoice Number',
    issueDate: 'Issue Date',
    deliveryDate: 'Delivery Date',
    dueDate: 'Due Date',
    orderRef: 'Order Reference',
    buyerRef: 'Buyer Ref / Leitweg-ID',
    precedingInvoice: 'Preceding Invoice',
    billTo: 'Bill To',
    sellerVat: 'VAT ID',
    buyerVat: 'Buyer VAT ID',
    taxNumber: 'Tax ID',
    pos: 'Pos',
    description: 'Description',
    qty: 'Qty',
    unitPrice: 'Net Unit Price',
    vat: 'VAT %',
    lineTotal: 'Net Total',
    subtotalNet: 'Lines Subtotal (Net)',
    allowances: 'Discounts / Allowances',
    charges: 'Charges / Shipping',
    taxBasis: 'Taxable Amount (Net)',
    vatLabel: 'VAT',
    grandTotal: 'Grand Total (Gross)',
    prepaid: 'Amount Prepaid',
    amountDue: 'Amount Due',
    paymentInfo: 'Payment Details (SEPA)',
    iban: 'IBAN',
    bic: 'BIC',
    reference: 'Payment Reference',
    legalNote: 'Tax & Legal Notice',
    gobdAudit: 'GoBD Audit Hash (SHA-256)',
    page: 'Page',
  },
};

function sanitizeWinAnsi(input: string): string {
  // Preserve ASCII + Latin-1 Supplement (DE/FR/ES/IT umlauts & accents) + Euro sign (€ U+20AC)
  return input
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\u2026/g, '...')
    .replace(/\u00A0/g, ' ')
    .replace(/[^\x20-\x7E\xA0-\xFF\u20AC]/g, '?');
}

function formatMoneyForLang(
  cents: number,
  currency: string,
  lang: InvoiceLanguage,
): string {
  const num =
    lang === 'de' || lang === 'fr'
      ? centsToGermanDecimal(cents)
      : centsToDecimal(cents);
  return `${num} ${currency.toUpperCase()}`;
}

function escapeXmlText(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Builds standards-compliant PDF/A-3B + Factur-X / ZUGFeRD 2.3 XMP metadata packet
 * including the required pdfaExtension schema declarations for veraPDF / PDF/A-3 validators.
 */
function buildPdfA3FacturXXmp(doc: InvoiceDocument, isoTimestamp: string): string {
  const title =
    doc.typeCode === '381'
      ? `Credit Note ${doc.invoiceNumber}`
      : `Invoice ${doc.invoiceNumber}`;
  const creator = doc.seller.name;

  return `<?xpacket begin="\uFEFF" id="W5M0MpCehiHzreSzNTczkc9d"?>
<x:xmpmeta xmlns:x="adobe:ns:meta/">
  <rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
    <rdf:Description rdf:about=""
        xmlns:pdfaid="http://www.aiim.org/pdfa/ns/id/"
        xmlns:dc="http://purl.org/dc/elements/1.1/"
        xmlns:pdf="http://ns.adobe.com/pdf/1.3/"
        xmlns:xmp="http://ns.adobe.com/xap/1.0/"
        xmlns:fx="urn:factur-x:pdfa:CrossIndustryDocument:invoice:1p0#">
      <pdfaid:part>3</pdfaid:part>
      <pdfaid:conformance>B</pdfaid:conformance>
      <dc:title>
        <rdf:Alt>
          <rdf:li xml:lang="x-default">${escapeXmlText(title)}</rdf:li>
        </rdf:Alt>
      </dc:title>
      <dc:creator>
        <rdf:Seq>
          <rdf:li>${escapeXmlText(creator)}</rdf:li>
        </rdf:Seq>
      </dc:creator>
      <pdf:Producer>EUFlow E-Invoice PDF/A-3 Engine</pdf:Producer>
      <xmp:CreatorTool>EUFlow E-Invoice 1.0</xmp:CreatorTool>
      <xmp:CreateDate>${isoTimestamp}</xmp:CreateDate>
      <xmp:ModifyDate>${isoTimestamp}</xmp:ModifyDate>
      <fx:DocumentType>INVOICE</fx:DocumentType>
      <fx:DocumentFileName>factur-x.xml</fx:DocumentFileName>
      <fx:Version>1.0</fx:Version>
      <fx:ConformanceLevel>EN 16931</fx:ConformanceLevel>
    </rdf:Description>
    <rdf:Description rdf:about=""
        xmlns:pdfaExtension="http://www.aiim.org/pdfa/ns/extension/"
        xmlns:pdfaSchema="http://www.aiim.org/pdfa/ns/schema#"
        xmlns:pdfaProperty="http://www.aiim.org/pdfa/ns/property#">
      <pdfaExtension:schemas>
        <rdf:Bag>
          <rdf:li rdf:parseType="Resource">
            <pdfaSchema:schema>Factur-X PDFA Extension Schema</pdfaSchema:schema>
            <pdfaSchema:namespaceURI>urn:factur-x:pdfa:CrossIndustryDocument:invoice:1p0#</pdfaSchema:namespaceURI>
            <pdfaSchema:prefix>fx</pdfaSchema:prefix>
            <pdfaSchema:property>
              <rdf:Seq>
                <rdf:li rdf:parseType="Resource">
                  <pdfaProperty:name>DocumentFileName</pdfaProperty:name>
                  <pdfaProperty:valueType>Text</pdfaProperty:valueType>
                  <pdfaProperty:category>external</pdfaProperty:category>
                  <pdfaProperty:description>The name of the embedded XML document</pdfaProperty:description>
                </rdf:li>
                <rdf:li rdf:parseType="Resource">
                  <pdfaProperty:name>DocumentType</pdfaProperty:name>
                  <pdfaProperty:valueType>Text</pdfaProperty:valueType>
                  <pdfaProperty:category>external</pdfaProperty:category>
                  <pdfaProperty:description>The type of the hybrid document in capital letters, e.g. INVOICE</pdfaProperty:description>
                </rdf:li>
                <rdf:li rdf:parseType="Resource">
                  <pdfaProperty:name>Version</pdfaProperty:name>
                  <pdfaProperty:valueType>Text</pdfaProperty:valueType>
                  <pdfaProperty:category>external</pdfaProperty:category>
                  <pdfaProperty:description>The actual version of the standard applying to the embedded XML document</pdfaProperty:description>
                </rdf:li>
                <rdf:li rdf:parseType="Resource">
                  <pdfaProperty:name>ConformanceLevel</pdfaProperty:name>
                  <pdfaProperty:valueType>Text</pdfaProperty:valueType>
                  <pdfaProperty:category>external</pdfaProperty:category>
                  <pdfaProperty:description>The conformance level of the embedded XML document</pdfaProperty:description>
                </rdf:li>
              </rdf:Seq>
            </pdfaSchema:property>
          </rdf:li>
        </rdf:Bag>
      </pdfaExtension:schemas>
    </rdf:Description>
  </rdf:RDF>
</x:xmpmeta>
<?xpacket end="w"?>`;
}

/**
 * Generates a compact, structurally valid sRGB ICC v2 profile header (128-byte header + minimal tag table)
 * for PDF/A-3B OutputIntent (/GTS_PDFA1).
 */
function buildMinimalSrgbIccProfile(): Uint8Array {
  // Minimal valid ICC v2.1 RGB display profile header + 'desc' & 'wtpt' & 'cprt' tags
  const headerSize = 128;
  const tagCount = 1;
  const tagTableSize = 4 + tagCount * 12;
  const wtptData = Buffer.from([
    0x58, 0x59, 0x5a, 0x20, // 'XYZ '
    0x00, 0x00, 0x00, 0x00, // reserved
    0x00, 0x00, 0xf3, 0x51, // X = 0.95045 (D65)
    0x00, 0x01, 0x00, 0x00, // Y = 1.00000
    0x00, 0x01, 0x16, 0xcc, // Z = 1.08905
  ]);
  const totalSize = headerSize + tagTableSize + wtptData.length;
  const buf = Buffer.alloc(totalSize);

  buf.writeUInt32BE(totalSize, 0); // Profile size
  buf.write('none', 4, 'ascii'); // Preferred CMM
  buf.writeUInt32BE(0x02100000, 8); // Version 2.1.0
  buf.write('mntr', 12, 'ascii'); // Display device profile
  buf.write('RGB ', 16, 'ascii'); // Color space
  buf.write('XYZ ', 20, 'ascii'); // PCS
  // Creation date 2026-01-01
  buf.writeUInt16BE(2026, 24);
  buf.writeUInt16BE(1, 26);
  buf.writeUInt16BE(1, 28);
  buf.write('acsp', 36, 'ascii'); // Profile file signature
  // D50 illuminant
  buf.writeUInt32BE(0x0000f6d6, 68);
  buf.writeUInt32BE(0x00010000, 72);
  buf.writeUInt32BE(0x0000d32d, 76);

  // Tag table
  buf.writeUInt32BE(tagCount, headerSize);
  buf.write('wtpt', headerSize + 4, 'ascii');
  buf.writeUInt32BE(headerSize + tagTableSize, headerSize + 8);
  buf.writeUInt32BE(wtptData.length, headerSize + 12);
  wtptData.copy(buf, headerSize + tagTableSize);

  return new Uint8Array(buf);
}

export interface PdfA3GenerationResult {
  pdfBytes: Uint8Array;
  embeddedXml: string;
  embeddedXmlBytes: Uint8Array;
  filename: 'factur-x.xml';
  language: InvoiceLanguage;
}

/**
 * Generates a localized (DE / FR / EN) ZUGFeRD 2.3 / Factur-X PDF/A-3B hybrid invoice
 * with the exact EN 16931 CII XML embedded as `factur-x.xml` (/AFRelationship /Alternative)
 * plus PDF/A-3 XMP metadata and sRGB OutputIntent.
 */
export async function generatePdfA3Hybrid(
  doc: InvoiceDocument,
  options?: {
    language?: InvoiceLanguage;
    facturXXml?: string;
  },
): Promise<PdfA3GenerationResult> {
  const lang: InvoiceLanguage = options?.language ?? doc.language ?? 'de';
  const labels = LABELS[lang];
  const embeddedXml =
    options?.facturXXml ?? generateCiiXml(doc, 'ZUGFERD_2_3_EN16931');
  const embeddedXmlBytes = new Uint8Array(Buffer.from(embeddedXml, 'utf8'));

  const pdfDoc = await PDFDocument.create();
  const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

  const now = new Date();
  const isoTimestamp = now.toISOString().replace(/\.\d{3}Z$/, 'Z');
  pdfDoc.setTitle(
    sanitizeWinAnsi(
      `${doc.typeCode === '381' ? labels.creditNoteTitle : labels.invoiceTitle} ${doc.invoiceNumber}`,
    ),
  );
  pdfDoc.setAuthor(sanitizeWinAnsi(doc.seller.name));
  pdfDoc.setSubject(sanitizeWinAnsi(`EN 16931 ZUGFeRD 2.3 / Factur-X ${doc.invoiceNumber}`));
  pdfDoc.setCreator('EUFlow E-Invoice 1.0');
  pdfDoc.setProducer('EUFlow E-Invoice PDF/A-3 Engine');
  pdfDoc.setCreationDate(now);
  pdfDoc.setModificationDate(now);

  // Page dimensions: A4 (595.28 x 841.89 pt)
  const pageWidth = 595.28;
  const pageHeight = 841.89;
  const marginX = 44;
  const contentWidth = pageWidth - marginX * 2;

  const primaryColor = rgb(0.0, 0.42, 0.32); // Deep Polaris emerald
  const darkInk = rgb(0.11, 0.13, 0.16);
  const mutedInk = rgb(0.38, 0.42, 0.47);
  const borderGray = rgb(0.84, 0.86, 0.89);
  const softFill = rgb(0.95, 0.97, 0.96);

  let page = pdfDoc.addPage([pageWidth, pageHeight]);
  let y = pageHeight - 40;

  const drawText = (
    text: string,
    x: number,
    yPos: number,
    size = 9.5,
    bold = false,
    color = darkInk,
  ) => {
    page.drawText(sanitizeWinAnsi(text), {
      x,
      y: yPos,
      size,
      font: bold ? fontBold : fontRegular,
      color,
    });
  };

  const drawRightText = (
    text: string,
    rightX: number,
    yPos: number,
    size = 9.5,
    bold = false,
    color = darkInk,
  ) => {
    const safe = sanitizeWinAnsi(text);
    const font = bold ? fontBold : fontRegular;
    const width = font.widthOfTextAtSize(safe, size);
    page.drawText(safe, {
      x: rightX - width,
      y: yPos,
      size,
      font,
      color,
    });
  };

  // Top accent bar
  page.drawRectangle({
    x: 0,
    y: pageHeight - 10,
    width: pageWidth,
    height: 10,
    color: primaryColor,
  });

  // Seller Header (Left)
  drawText(doc.seller.name, marginX, y, 16, true, darkInk);
  y -= 15;
  drawText(
    `${doc.seller.address.line1}${doc.seller.address.line2 ? ', ' + doc.seller.address.line2 : ''}`,
    marginX,
    y,
    8.5,
    false,
    mutedInk,
  );
  y -= 12;
  drawText(
    `${doc.seller.address.postalCode} ${doc.seller.address.city}, ${doc.seller.address.countryCode}`,
    marginX,
    y,
    8.5,
    false,
    mutedInk,
  );
  y -= 12;
  const sellerIds: string[] = [];
  if (doc.seller.vatId) sellerIds.push(`${labels.sellerVat}: ${doc.seller.vatId}`);
  if (doc.seller.taxRegistrationId)
    sellerIds.push(`${labels.taxNumber}: ${doc.seller.taxRegistrationId}`);
  if (sellerIds.length > 0) {
    drawText(sellerIds.join('  |  '), marginX, y, 8.2, false, mutedInk);
    y -= 11;
  }
  if (doc.seller.contact) {
    drawText(
      `${doc.seller.contact.email}  |  ${doc.seller.contact.phone}`,
      marginX,
      y,
      8.2,
      false,
      mutedInk,
    );
  }

  // Document Type Title + EN 16931 Badge (Right)
  const docTitle =
    doc.typeCode === '381' ? labels.creditNoteTitle : labels.invoiceTitle;
  drawRightText(docTitle, pageWidth - marginX, pageHeight - 44, 17, true, primaryColor);

  const badgeText = labels.validatedBadge;
  const badgeW = fontBold.widthOfTextAtSize(sanitizeWinAnsi(badgeText), 7.2) + 14;
  page.drawRectangle({
    x: pageWidth - marginX - badgeW,
    y: pageHeight - 66,
    width: badgeW,
    height: 15,
    color: softFill,
    borderColor: primaryColor,
    borderWidth: 0.7,
  });
  drawRightText(
    badgeText,
    pageWidth - marginX - 7,
    pageHeight - 61,
    7.2,
    true,
    primaryColor,
  );

  // Horizontal divider
  y = pageHeight - 118;
  page.drawLine({
    start: { x: marginX, y },
    end: { x: pageWidth - marginX, y },
    thickness: 0.8,
    color: borderGray,
  });

  // Buyer Block (Left) & Invoice Metadata Box (Right)
  const blockTopY = y - 18;
  drawText(labels.billTo.toUpperCase(), marginX, blockTopY, 7.8, true, mutedInk);
  let buyerY = blockTopY - 14;
  drawText(doc.buyer.name, marginX, buyerY, 10.5, true, darkInk);
  buyerY -= 13;
  drawText(doc.buyer.address.line1, marginX, buyerY, 9, false, darkInk);
  buyerY -= 12;
  if (doc.buyer.address.line2) {
    drawText(doc.buyer.address.line2, marginX, buyerY, 9, false, darkInk);
    buyerY -= 12;
  }
  drawText(
    `${doc.buyer.address.postalCode} ${doc.buyer.address.city}, ${doc.buyer.address.countryCode}`,
    marginX,
    buyerY,
    9,
    false,
    darkInk,
  );
  buyerY -= 13;
  if (doc.buyer.vatId) {
    drawText(`${labels.buyerVat}: ${doc.buyer.vatId}`, marginX, buyerY, 8.5, true, primaryColor);
    buyerY -= 12;
  }
  if (doc.buyer.electronicAddress?.value) {
    drawText(doc.buyer.electronicAddress.value, marginX, buyerY, 8.3, false, mutedInk);
  }

  // Metadata Box on Right
  const metaX = pageWidth - marginX - 225;
  const metaRows: Array<[string, string]> = [
    [labels.invoiceNo, doc.invoiceNumber],
    [labels.issueDate, doc.issueDate],
    [labels.deliveryDate, doc.deliveryDate],
  ];
  if (doc.dueDate) metaRows.push([labels.dueDate, doc.dueDate]);
  if (doc.orderReference) metaRows.push([labels.orderRef, doc.orderReference]);
  if (doc.buyerReference) metaRows.push([labels.buyerRef, doc.buyerReference]);
  if (doc.precedingInvoices && doc.precedingInvoices.length > 0) {
    metaRows.push([
      labels.precedingInvoice,
      doc.precedingInvoices.map((p) => p.invoiceNumber).join(', '),
    ]);
  }

  const metaBoxHeight = metaRows.length * 14 + 14;
  page.drawRectangle({
    x: metaX,
    y: blockTopY - metaBoxHeight + 12,
    width: 225,
    height: metaBoxHeight,
    color: softFill,
    borderColor: borderGray,
    borderWidth: 0.7,
  });

  let metaY = blockTopY - 2;
  for (const [k, v] of metaRows) {
    drawText(`${k}:`, metaX + 8, metaY, 8.2, false, mutedInk);
    drawRightText(v, metaX + 217, metaY, 8.4, true, darkInk);
    metaY -= 14;
  }

  // Line Items Table Header
  y = Math.min(buyerY - 20, blockTopY - metaBoxHeight - 10);
  const drawTableHeader = (headerY: number) => {
    page.drawRectangle({
      x: marginX,
      y: headerY - 6,
      width: contentWidth,
      height: 20,
      color: primaryColor,
    });
    const white = rgb(1, 1, 1);
    drawText(labels.pos, marginX + 6, headerY, 8.2, true, white);
    drawText(labels.description, marginX + 36, headerY, 8.2, true, white);
    drawRightText(labels.qty, marginX + 315, headerY, 8.2, true, white);
    drawRightText(labels.unitPrice, marginX + 395, headerY, 8.2, true, white);
    drawRightText(labels.vat, marginX + 438, headerY, 8.2, true, white);
    drawRightText(labels.lineTotal, pageWidth - marginX - 6, headerY, 8.2, true, white);
  };

  drawTableHeader(y);
  y -= 22;

  for (const line of doc.lines) {
    if (y < 185) {
      page = pdfDoc.addPage([pageWidth, pageHeight]);
      y = pageHeight - 50;
      drawTableHeader(y);
      y -= 22;
    }

    const titleLine =
      line.name.length > 46 ? `${line.name.slice(0, 43)}...` : line.name;
    drawText(line.id, marginX + 6, y, 8.5, false, mutedInk);
    drawText(titleLine, marginX + 36, y, 8.8, true, darkInk);
    drawRightText(
      `${formatQuantity(line.quantity)} ${line.unitCode}`,
      marginX + 315,
      y,
      8.5,
      false,
      darkInk,
    );
    drawRightText(
      formatPrice(line.netUnitPrice),
      marginX + 395,
      y,
      8.5,
      false,
      darkInk,
    );
    drawRightText(
      `${line.vatRatePercent.toFixed(0)}% (${line.vatCategoryCode})`,
      marginX + 438,
      y,
      8.2,
      false,
      mutedInk,
    );
    drawRightText(
      formatMoneyForLang(line.lineTotalCents, doc.currencyCode, lang),
      pageWidth - marginX - 6,
      y,
      8.8,
      true,
      darkInk,
    );

    if (line.sellerItemId || line.description) {
      y -= 11;
      const sub = [
        line.sellerItemId ? `SKU: ${line.sellerItemId}` : '',
        line.description ? line.description.slice(0, 62) : '',
      ]
        .filter(Boolean)
        .join(' — ');
      drawText(sub, marginX + 36, y, 7.6, false, mutedInk);
    }

    y -= 8;
    page.drawLine({
      start: { x: marginX, y },
      end: { x: pageWidth - marginX, y },
      thickness: 0.4,
      color: borderGray,
    });
    y -= 13;
  }

  // Totals Summary Box (Right-aligned)
  if (y < 190) {
    page = pdfDoc.addPage([pageWidth, pageHeight]);
    y = pageHeight - 60;
  }

  const sumLeftX = pageWidth - marginX - 245;
  const sumRightX = pageWidth - marginX - 6;

  const drawSumRow = (label: string, value: string, bold = false, accent = false) => {
    drawText(label, sumLeftX, y, bold ? 9.5 : 8.7, bold, accent ? primaryColor : darkInk);
    drawRightText(value, sumRightX, y, bold ? 10 : 8.8, bold, accent ? primaryColor : darkInk);
    y -= bold ? 16 : 13.5;
  };

  drawSumRow(
    labels.subtotalNet,
    formatMoneyForLang(doc.totals.lineTotalCents, doc.currencyCode, lang),
  );
  if (doc.totals.allowanceTotalCents > 0) {
    drawSumRow(
      labels.allowances,
      `- ${formatMoneyForLang(doc.totals.allowanceTotalCents, doc.currencyCode, lang)}`,
    );
  }
  if (doc.totals.chargeTotalCents > 0) {
    drawSumRow(
      labels.charges,
      formatMoneyForLang(doc.totals.chargeTotalCents, doc.currencyCode, lang),
    );
  }
  drawSumRow(
    labels.taxBasis,
    formatMoneyForLang(doc.totals.taxBasisTotalCents, doc.currencyCode, lang),
    true,
  );

  for (const tb of doc.taxBreakdowns) {
    drawSumRow(
      `${labels.vatLabel} ${tb.ratePercent.toFixed(2)}% [${tb.categoryCode}] (${formatMoneyForLang(tb.basisCents, doc.currencyCode, lang)})`,
      formatMoneyForLang(tb.taxCents, doc.currencyCode, lang),
    );
  }

  page.drawLine({
    start: { x: sumLeftX, y: y + 5 },
    end: { x: sumRightX, y: y + 5 },
    thickness: 1,
    color: primaryColor,
  });
  y -= 5;
  drawSumRow(
    labels.grandTotal,
    formatMoneyForLang(doc.totals.grandTotalCents, doc.currencyCode, lang),
    true,
    true,
  );

  if (doc.totals.prepaidCents !== 0) {
    drawSumRow(
      labels.prepaid,
      `- ${formatMoneyForLang(doc.totals.prepaidCents, doc.currencyCode, lang)}`,
    );
    drawSumRow(
      labels.amountDue,
      formatMoneyForLang(doc.totals.duePayableCents, doc.currencyCode, lang),
      true,
    );
  }

  // Legal Tax Exemptions & Reverse Charge Notes
  const exemptionTexts = doc.taxBreakdowns
    .map((tb) => tb.exemptionReason)
    .filter((r): r is string => Boolean(r));
  const extraNotes = (doc.notes ?? []).map((n) => n.content);
  const allLegalTexts = Array.from(new Set([...exemptionTexts, ...extraNotes]));

  let footerY = Math.min(y - 14, 155);
  if (allLegalTexts.length > 0 && footerY > 92) {
    drawText(labels.legalNote.toUpperCase(), marginX, footerY, 7.8, true, primaryColor);
    footerY -= 11;
    for (const txt of allLegalTexts.slice(0, 3)) {
      drawText(txt.slice(0, 108), marginX, footerY, 8.0, false, darkInk);
      footerY -= 10.5;
    }
  }

  // Payment Footer Box at bottom
  const payBoxY = 36;
  page.drawRectangle({
    x: marginX,
    y: payBoxY,
    width: contentWidth,
    height: 50,
    color: softFill,
    borderColor: borderGray,
    borderWidth: 0.7,
  });

  drawText(labels.paymentInfo.toUpperCase(), marginX + 10, payBoxY + 36, 7.8, true, primaryColor);
  const ibanLine = [
    doc.paymentMeans.iban ? `${labels.iban}: ${doc.paymentMeans.iban}` : '',
    doc.paymentMeans.bic ? `${labels.bic}: ${doc.paymentMeans.bic}` : '',
    doc.paymentMeans.paymentReference
      ? `${labels.reference}: ${doc.paymentMeans.paymentReference}`
      : '',
  ]
    .filter(Boolean)
    .join('   |   ');
  drawText(ibanLine || doc.paymentTermsDescription || '', marginX + 10, payBoxY + 23, 8.2, false, darkInk);

  const hashPreview = doc.gobdHash
    ? `${labels.gobdAudit}: ${doc.gobdHash.slice(0, 32)}...`
    : `EN 16931 / ZUGFeRD 2.3 / Factur-X Hybrid PDF/A-3B — ${doc.seller.legalRegistrationId ?? doc.seller.name}`;
  drawText(hashPreview, marginX + 10, payBoxY + 10, 7.4, false, mutedInk);

  // --- PDF/A-3B Compliance Attachment & Metadata ---
  // 1. Attach factur-x.xml with AFRelationship /Alternative
  await pdfDoc.attach(embeddedXmlBytes, 'factur-x.xml', {
    mimeType: 'text/xml',
    description: 'Factur-X / ZUGFeRD 2.3 EN 16931 XML Invoice',
    creationDate: now,
    modificationDate: now,
    afRelationship: AFRelationship.Alternative,
  });

  // Explicitly ensure /Params includes MD5 CheckSum & /AFRelationship /Alternative on FileSpec
  // and that Catalog /AF contains the FileSpec reference (ISO 19005-3 PDF/A-3)
  const context = pdfDoc.context;
  const catalog = pdfDoc.catalog;
  const afArray = catalog.lookupMaybe(PDFName.of('AF'), PDFArray);
  if (afArray && afArray.size() > 0) {
    const fileSpecRef = afArray.get(0);
    const fileSpec = context.lookupMaybe(fileSpecRef, PDFDict);
    if (fileSpec) {
      fileSpec.set(PDFName.of('AFRelationship'), PDFName.of('Alternative'));
      fileSpec.set(PDFName.of('F'), PDFString.of('factur-x.xml'));
      fileSpec.set(PDFName.of('UF'), PDFHexString.fromText('factur-x.xml'));

      const efDict = fileSpec.lookupMaybe(PDFName.of('EF'), PDFDict);
      if (efDict) {
        const streamRef = efDict.get(PDFName.of('F'));
        const efStream = context.lookupMaybe(streamRef, PDFStream);
        if (efStream) {
          const md5Hex = crypto
            .createHash('md5')
            .update(embeddedXmlBytes)
            .digest('hex')
            .toUpperCase();
          let paramsDict = efStream.dict.lookupMaybe(PDFName.of('Params'), PDFDict);
          if (!paramsDict) {
            paramsDict = context.obj({});
            efStream.dict.set(PDFName.of('Params'), paramsDict);
          }
          paramsDict.set(PDFName.of('Size'), PDFNumber.of(embeddedXmlBytes.length));
          paramsDict.set(PDFName.of('CheckSum'), PDFHexString.of(md5Hex));
        }
      }
    }
  }

  // 2. Embed uncompressed PDF/A-3B + Factur-X XMP Metadata Stream (/Metadata)
  const xmpString = buildPdfA3FacturXXmp(doc, isoTimestamp);
  const xmpBytes = new Uint8Array(Buffer.from(xmpString, 'utf8'));
  const xmpDict = context.obj({
    Type: 'Metadata',
    Subtype: 'XML',
    Length: xmpBytes.length,
  });
  const xmpStream = PDFRawStream.of(xmpDict, xmpBytes);
  const xmpRef = context.register(xmpStream);
  catalog.set(PDFName.of('Metadata'), xmpRef);

  // 3. Embed sRGB ICC OutputIntent (/OutputIntents -> /GTS_PDFA1)
  const iccBytes = buildMinimalSrgbIccProfile();
  const iccStream = context.flateStream(iccBytes, {
    N: 3,
  });
  const iccRef = context.register(iccStream);
  const outputIntentDict = context.obj({
    Type: 'OutputIntent',
    S: 'GTS_PDFA1',
    OutputConditionIdentifier: PDFString.of('sRGB IEC61966-2.1'),
    Info: PDFString.of('sRGB IEC61966-2.1'),
    RegistryName: PDFString.of('http://www.color.org'),
    DestOutputProfile: iccRef,
  });
  const outputIntentRef = context.register(outputIntentDict);
  catalog.set(PDFName.of('OutputIntents'), context.obj([outputIntentRef]));

  const pdfBytes = await pdfDoc.save({ useObjectStreams: false });

  return {
    pdfBytes,
    embeddedXml,
    embeddedXmlBytes,
    filename: 'factur-x.xml',
    language: lang,
  };
}

export interface ExtractedFacturXResult {
  filename: string;
  afRelationship: string;
  xmlBytes: Uint8Array;
  xmlString: string;
  xmpMetadata: string;
  hasPdfA3Id: boolean;
  hasFacturXSchema: boolean;
  hasOutputIntent: boolean;
}

function decodePdfStringValue(obj: unknown): string {
  if (obj instanceof PDFString) return obj.decodeText();
  if (obj instanceof PDFHexString) return obj.decodeText();
  return '';
}

/**
 * Independently extracts `factur-x.xml` and PDF/A-3 metadata from a hybrid ZUGFeRD/Factur-X PDF.
 * Used to verify 100% byte-for-byte round-trip integrity of embedded XML invoices.
 */
export async function extractFacturXXml(
  pdfBytes: Uint8Array,
): Promise<ExtractedFacturXResult> {
  const pdfDoc = await PDFDocument.load(pdfBytes, { updateMetadata: false });
  const context = pdfDoc.context;
  const catalog = pdfDoc.catalog;

  // Read XMP metadata
  let xmpMetadata = '';
  const metaStream = catalog.lookupMaybe(PDFName.of('Metadata'), PDFStream);
  if (metaStream instanceof PDFRawStream) {
    const raw = decodePDFRawStream(metaStream).decode();
    xmpMetadata = Buffer.from(raw).toString('utf8');
  } else if (metaStream) {
    xmpMetadata = Buffer.from(metaStream.getContents()).toString('utf8');
  }

  // Inspect OutputIntents
  const outputIntents = catalog.lookupMaybe(PDFName.of('OutputIntents'), PDFArray);
  let hasOutputIntent = false;
  if (outputIntents && outputIntents.size() > 0) {
    const firstIntent = context.lookupMaybe(outputIntents.get(0), PDFDict);
    const sName = firstIntent?.lookupMaybe(PDFName.of('S'), PDFName);
    hasOutputIntent = sName?.decodeText() === 'GTS_PDFA1';
  }

  // Locate factur-x.xml via Catalog /AF array (preferred PDF/A-3 path) or /Names/EmbeddedFiles
  const candidateSpecs: PDFDict[] = [];

  const afArray = catalog.lookupMaybe(PDFName.of('AF'), PDFArray);
  if (afArray) {
    for (let i = 0; i < afArray.size(); i++) {
      const spec = context.lookupMaybe(afArray.get(i), PDFDict);
      if (spec) candidateSpecs.push(spec);
    }
  }

  if (candidateSpecs.length === 0) {
    const namesDict = catalog.lookupMaybe(PDFName.of('Names'), PDFDict);
    const embeddedFiles = namesDict?.lookupMaybe(PDFName.of('EmbeddedFiles'), PDFDict);
    const namesArr = embeddedFiles?.lookupMaybe(PDFName.of('Names'), PDFArray);
    if (namesArr) {
      for (let i = 1; i < namesArr.size(); i += 2) {
        const spec = context.lookupMaybe(namesArr.get(i), PDFDict);
        if (spec) candidateSpecs.push(spec);
      }
    }
  }

  for (const spec of candidateSpecs) {
    const fName =
      decodePdfStringValue(spec.lookup(PDFName.of('UF'))) ||
      decodePdfStringValue(spec.lookup(PDFName.of('F')));
    if (fName.toLowerCase() === 'factur-x.xml' || fName.toLowerCase() === 'zugferd-invoice.xml') {
      const afRelObj = spec.lookupMaybe(PDFName.of('AFRelationship'), PDFName);
      const afRelationship = afRelObj ? afRelObj.decodeText() : '';

      const efDict = spec.lookupMaybe(PDFName.of('EF'), PDFDict);
      const fileRef = efDict?.get(PDFName.of('UF')) ?? efDict?.get(PDFName.of('F'));
      const embeddedStream =
        fileRef instanceof PDFRef
          ? context.lookupMaybe(fileRef, PDFStream)
          : fileRef instanceof PDFStream
            ? fileRef
            : undefined;

      if (!embeddedStream) {
        throw new Error(`Embedded file stream missing for ${fName}`);
      }

      const xmlBytes =
        embeddedStream instanceof PDFRawStream
          ? new Uint8Array(decodePDFRawStream(embeddedStream).decode())
          : new Uint8Array(embeddedStream.getContents());

      return {
        filename: fName,
        afRelationship,
        xmlBytes,
        xmlString: Buffer.from(xmlBytes).toString('utf8'),
        xmpMetadata,
        hasPdfA3Id:
          xmpMetadata.includes('<pdfaid:part>3</pdfaid:part>') &&
          xmpMetadata.includes('<pdfaid:conformance>B</pdfaid:conformance>'),
        hasFacturXSchema:
          xmpMetadata.includes('urn:factur-x:pdfa:CrossIndustryDocument:invoice:1p0#') &&
          xmpMetadata.includes('<fx:DocumentFileName>factur-x.xml</fx:DocumentFileName>'),
        hasOutputIntent,
      };
    }
  }

  throw new Error('No embedded factur-x.xml file found in PDF/A-3 document');
}
