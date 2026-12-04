import PDFDocument from 'pdfkit';
import { DonationOrder, DonationLineItem, Cause, ComplianceRecord } from '@prisma/client';

type FullOrder = DonationOrder & {
  lineItems: (DonationLineItem & { cause: Cause })[];
  complianceRecord: ComplianceRecord | null;
};

export async function generateDonationReceiptPdf(order: FullOrder): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ margin: 50, size: 'A4' });
    const chunks: Buffer[] = [];
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    doc.fillColor('#14532D').fontSize(20).text('ACT FOUNDATIONS');
    doc.fillColor('#57534E').fontSize(9).text('Registered Charitable & Humanitarian Organization (India) | Direct Ground Execution');
    doc.moveDown(0.5);
    doc.moveTo(50, doc.y).lineTo(545, doc.y).stroke('#E7E0D4');
    doc.moveDown(1);

    const serial = order.complianceRecord?.receiptSerialNumber || order.publicRef;
    doc.fillColor('#1C1917').fontSize(13).text('OFFICIAL DONATION RECEIPT');
    doc.fontSize(10).fillColor('#57534E');
    doc.text(`Receipt Serial No: ${serial}`);
    doc.text(`Order Reference: ${order.publicRef}`);
    doc.text(`Date (UTC): ${(order.paidAt ?? order.createdAt).toISOString().slice(0, 10)}`);
    doc.text(`Donor Name: ${order.donorFirstName} ${order.donorLastName}`);
    doc.text(`Donor Email: ${order.donorEmail}`);
    if (order.complianceRecord?.donorCountry) {
      doc.text(`Country / Nationality: ${order.complianceRecord.donorCountry} / ${order.complianceRecord.donorNationality}`);
    }
    if (order.complianceRecord?.donorPan) {
      doc.text(`Donor PAN (80G): ${order.complianceRecord.donorPan}`);
    }
    doc.moveDown(1);

    doc.fillColor('#14532D').fontSize(11).text('Itemized Contribution Breakdown');
    doc.moveDown(0.4);
    order.lineItems.forEach((item, idx) => {
      const amt = (item.totalAmountMinor / 100).toFixed(2);
      doc.fillColor('#1C1917').fontSize(10).text(`${idx + 1}. ${item.cause.title} [${item.fundTag}] x${item.quantity} — ${order.currency} ${amt}`);
    });

    doc.moveDown(0.8);
    doc.fontSize(12).fillColor('#14532D').text(`Total Paid: ${order.currency} ${(order.totalMinor / 100).toFixed(2)}`);
    doc.fontSize(9).fillColor('#57534E').text(`INR Accounting Snapshot: INR ${(order.inrEquivalentMinor / 100).toFixed(2)} (FX: ${order.fxRateToInr})`);
    doc.moveDown(1.5);

    doc.fontSize(8.5).fillColor('#57534E');
    if (order.complianceRecord?.is80gEligible) {
      doc.text('80G Tax Exemption Disclosure: Eligible domestic INR contributions qualify for deduction under Section 80G of the Income Tax Act, 1961 (India).');
    } else {
      doc.text('FCRA Disclosure: Received as a foreign contribution under India’s Foreign Contribution (Regulation) Act framework for direct humanitarian & charitable execution in India. No third-party NGO sub-granting.');
    }

    doc.end();
  });
}

export async function generateAnnualStatementPdf(params: {
  donorEmail: string;
  donorName: string;
  fiscalYear: string;
  orders: FullOrder[];
}): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ margin: 50, size: 'A4' });
    const chunks: Buffer[] = [];
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    doc.fillColor('#14532D').fontSize(20).text('ACT FOUNDATIONS');
    doc.fillColor('#57534E').fontSize(10).text(`Consolidated Annual Giving & Tax Statement — FY ${params.fiscalYear}`);
    doc.moveDown(0.5);
    doc.moveTo(50, doc.y).lineTo(545, doc.y).stroke('#E7E0D4');
    doc.moveDown(1);

    doc.fillColor('#1C1917').fontSize(10);
    doc.text(`Donor: ${params.donorName}`);
    doc.text(`Email: ${params.donorEmail}`);
    doc.text(`Total Donations in FY ${params.fiscalYear}: ${params.orders.length}`);
    doc.moveDown(1);

    let totalInrMinor = 0;
    let total80gInrMinor = 0;

    params.orders.forEach((o, i) => {
      totalInrMinor += o.inrEquivalentMinor;
      if (o.complianceRecord?.is80gEligible) total80gInrMinor += o.inrEquivalentMinor;
      const dateStr = (o.paidAt ?? o.createdAt).toISOString().slice(0, 10);
      const serial = o.complianceRecord?.receiptSerialNumber || o.publicRef;
      doc.fillColor('#1C1917').fontSize(9.5).text(
        `${i + 1}. ${dateStr} | ${serial} | ${o.currency} ${(o.totalMinor / 100).toFixed(2)} (INR ${(o.inrEquivalentMinor / 100).toFixed(2)}) ${o.complianceRecord?.is80gEligible ? '[80G]' : '[FCRA]'}`
      );
    });

    doc.moveDown(1);
    doc.fillColor('#14532D').fontSize(11).text(`Total Contributions (INR Equivalent): INR ${(totalInrMinor / 100).toFixed(2)}`);
    if (total80gInrMinor > 0) {
      doc.text(`Eligible 80G Domestic Total: INR ${(total80gInrMinor / 100).toFixed(2)}`);
    }
    doc.moveDown(1);
    doc.fillColor('#57534E').fontSize(8.5).text(
      'This consolidated statement summarizes all completed charitable contributions made to Act Foundations during the specified Indian Fiscal Year (April 1 – March 31).'
    );

    doc.end();
  });
}
