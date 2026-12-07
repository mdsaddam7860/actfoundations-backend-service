import { PrismaClient, Role, CauseCategory, FundTag } from '@prisma/client';
import bcrypt from 'bcryptjs';

const prisma = new PrismaClient();

async function main() {
  const adminHash = await bcrypt.hash('ActAdmin@2026!', 12);

  await prisma.user.upsert({
    where: { email: 'admin@actfoundations.org' },
    update: {},
    create: {
      email: 'admin@actfoundations.org',
      firstName: 'Tariq',
      lastName: 'Ahmad',
      role: Role.SUPER_ADMIN,
      passwordHash: adminHash,
    },
  });

  await prisma.user.upsert({
    where: { email: 'finance@actfoundations.org' },
    update: {},
    create: {
      email: 'finance@actfoundations.org',
      firstName: 'Ayesha',
      lastName: 'Siddiqui',
      role: Role.FINANCE_COMPLIANCE,
      passwordHash: adminHash,
    },
  });

  await prisma.user.upsert({
    where: { email: 'field.bihar@actfoundations.org' },
    update: {},
    create: {
      email: 'field.bihar@actfoundations.org',
      firstName: 'Imran',
      lastName: 'Khan',
      role: Role.FIELD_COORDINATOR,
      assignedState: 'Bihar',
      passwordHash: adminHash,
    },
  });

  const causes = [
    {
      slug: 'qurbani-in-india',
      title: 'Qurbani / Udhiyah in India',
      subtitle: 'Shariah-compliant sacrifice executed directly in underserved Indian villages with photo & video proof.',
      description: 'Fulfill your Qurbani obligation in Bihar, Uttar Pradesh, Assam, and Jharkhand. Meat is distributed fresh on Eid days to widows, orphans, and daily-wage families.',
      category: CauseCategory.CORE_ISLAMIC_SEASONAL,
      fundTag: FundTag.QURBANI,
      requiresRitualData: true,
      fcraPurposeCode: 'RELIGIOUS_HUMANITARIAN_RELIEF',
      targetIndianState: 'Bihar',
      maxSlotCapacity: 1400,
      soldSlots: 312,
      istCutoffAt: new Date('2027-05-18T12:30:00.000Z'),
      hijriLabel: 'Dhul Hijjah 1448',
      gregorianLabel: 'May 2027',
      isPublished: true,
      tiers: [
        {
          label: '1/7th Large Animal Share',
          description: 'Feeds ~12 families in rural India',
          slotsCost: 1,
          pricesMinor: { USD: 5500, GBP: 4500, EUR: 5200, AED: 20500, SAR: 21000, MYR: 25000, INR: 450000 },
        },
        {
          label: 'Full Goat / Sheep',
          description: 'Single animal Qurbani with personalized Dua video',
          slotsCost: 1,
          pricesMinor: { USD: 14500, GBP: 11500, EUR: 13500, AED: 53500, SAR: 54500, MYR: 65000, INR: 1200000 },
        },
        {
          label: 'Full Large Animal (7 Shares)',
          description: 'Feeds ~85 families across a village cluster',
          slotsCost: 7,
          pricesMinor: { USD: 37500, GBP: 29500, EUR: 35000, AED: 138000, SAR: 141000, MYR: 169000, INR: 3100000 },
        },
      ],
    },
    {
      slug: 'aqiqah-in-india',
      title: 'Aqiqah in India',
      subtitle: 'Celebrate your newborn with Sunnah Aqiqah and fresh cooked or raw meat distribution.',
      description: 'Our ground coordinators execute Aqiqah within 48 hours of booking, reciting your child’s name in Dua and delivering photo/video proof via WhatsApp.',
      category: CauseCategory.CORE_ISLAMIC_SEASONAL,
      fundTag: FundTag.AQIQAH,
      requiresRitualData: true,
      fcraPurposeCode: 'RELIGIOUS_HUMANITARIAN_RELIEF',
      targetIndianState: 'Uttar Pradesh',
      isPublished: true,
      tiers: [
        {
          label: '1 Goat (Baby Girl / Single Share)',
          description: 'Includes fresh distribution to madrasa students & poor families',
          slotsCost: 1,
          pricesMinor: { USD: 14500, GBP: 11500, EUR: 13500, AED: 53500, SAR: 54500, MYR: 65000, INR: 1200000 },
        },
        {
          label: '2 Goats (Baby Boy Sunnah)',
          description: 'Two healthy goats with cooked meal distribution option',
          slotsCost: 2,
          pricesMinor: { USD: 28500, GBP: 22500, EUR: 26500, AED: 105000, SAR: 107000, MYR: 128000, INR: 2350000 },
        },
      ],
    },
    {
      slug: 'zakat-in-india',
      title: '100% Zakat Distribution in India',
      subtitle: 'Strictly ring-fenced Zakat al-Mal & Zakat al-Fitr delivered directly to verified Mustahiqeen.',
      description: 'Every rupee of Zakat is ring-fenced in our ledger and distributed directly as cash stipends, orphan support, widow livelihoods, and essential food kits.',
      category: CauseCategory.CORE_ISLAMIC_SEASONAL,
      fundTag: FundTag.ZAKAT,
      isRecurringEligible: true,
      fcraPurposeCode: 'POVERTY_ALLEVIATION_FOOD',
      targetIndianState: 'Pan-India',
      isPublished: true,
      tiers: [
        {
          label: 'Zakat al-Fitr (Fitrana) - 1 Person',
          description: 'Staple grain equivalent distributed before Eid prayer',
          slotsCost: 0,
          pricesMinor: { USD: 1000, GBP: 800, EUR: 900, AED: 3500, SAR: 3500, MYR: 4500, INR: 25000 },
        },
        {
          label: 'Zakat Family Relief Package',
          description: 'Direct cash + essentials for one Zakat-eligible household',
          slotsCost: 0,
          pricesMinor: { USD: 10000, GBP: 8000, EUR: 9200, AED: 36500, SAR: 37500, MYR: 45000, INR: 800000 },
        },
      ],
    },
    {
      slug: 'ramadan-in-india',
      title: 'Ramadan Iftar, Suhoor & Ration Kits',
      subtitle: 'Nourish fasting families across rural India throughout the blessed month.',
      description: 'Provide a full month of staples (rice, flour, lentils, cooking oil, dates) or sponsor daily hot Iftar Dastarkhwans.',
      category: CauseCategory.FOOD_HUNGER_RELIEF,
      fundTag: FundTag.SADAQAH,
      fcraPurposeCode: 'POVERTY_ALLEVIATION_FOOD',
      targetIndianState: 'Bihar',
      hijriLabel: 'Ramadan 1448',
      gregorianLabel: 'Feb–Mar 2027',
      isPublished: true,
      tiers: [
        {
          label: 'Monthly Family Ration Kit',
          description: 'Feeds a family of 5 for the entire month of Ramadan',
          slotsCost: 0,
          pricesMinor: { USD: 4500, GBP: 3600, EUR: 4200, AED: 16500, SAR: 17000, MYR: 20500, INR: 360000 },
        },
        {
          label: 'Sponsor 50 Hot Iftar Meals',
          description: 'Daily community Dastarkhwan serving laborers & widows',
          slotsCost: 0,
          pricesMinor: { USD: 7500, GBP: 6000, EUR: 7000, AED: 27500, SAR: 28000, MYR: 34000, INR: 600000 },
        },
      ],
    },
    {
      slug: 'water-wells-india',
      title: 'Sadaqah Jariyah Hand Pumps & Borewells',
      subtitle: 'Build lasting clean water sources in water-scarce Indian villages with a custom name plaque.',
      description: 'Each hand pump or deep borewell serves 20–80 families daily with GPS coordinates, plaque photo, and completion video.',
      category: CauseCategory.SADAQAH_JARIYAH,
      fundTag: FundTag.SADAQAH,
      requiresRitualData: true,
      fcraPurposeCode: 'WATER_SANITATION',
      targetIndianState: 'Assam',
      isPublished: true,
      tiers: [
        {
          label: 'Village Hand Pump (with Plaque)',
          description: 'Complete installation in 3–4 weeks with GPS & video proof',
          slotsCost: 0,
          pricesMinor: { USD: 32000, GBP: 25500, EUR: 29500, AED: 117500, SAR: 120000, MYR: 145000, INR: 2600000 },
        },
        {
          label: 'Deep Community Borewell',
          description: 'High-depth motorized or heavy-duty pump for arid regions',
          slotsCost: 0,
          pricesMinor: { USD: 125000, GBP: 99000, EUR: 115000, AED: 459000, SAR: 468000, MYR: 565000, INR: 10500000 },
        },
      ],
    },
    {
      slug: 'orphan-sponsorship-india',
      title: 'Orphan Sponsorship (Kafalah) in India',
      subtitle: 'Monthly education, nutrition, healthcare, and mentorship for orphaned children.',
      description: 'Sponsor an orphan child in Bihar, UP, West Bengal, or Jharkhand with annual progress updates and direct guardian support.',
      category: CauseCategory.SOCIAL_EDUCATION_WELFARE,
      fundTag: FundTag.ZAKAT,
      isRecurringEligible: true,
      fcraPurposeCode: 'EDUCATION_ORPHAN_WELFARE',
      targetIndianState: 'Jharkhand',
      isPublished: true,
      tiers: [
        {
          label: 'Monthly Orphan Kafalah',
          description: 'Covers school fees, books, uniform, and monthly nutrition',
          slotsCost: 0,
          pricesMinor: { USD: 4000, GBP: 3200, EUR: 3700, AED: 14500, SAR: 15000, MYR: 18000, INR: 320000 },
        },
        {
          label: 'Annual Orphan Sponsorship (12 Months)',
          description: 'Full year of education & family welfare security',
          slotsCost: 0,
          pricesMinor: { USD: 48000, GBP: 38400, EUR: 44400, AED: 174000, SAR: 180000, MYR: 216000, INR: 3840000 },
        },
      ],
    },
  ];


  for (const c of causes) {
    const { tiers, ...causeData } = c;
    const existing = await prisma.cause.findUnique({ where: { slug: c.slug } });
    if (!existing) {
      await prisma.cause.create({
        data: {
          ...causeData,
          tiers: { create: tiers },
        },
      });
    }
  }

  const defaultFundTags = [
    {
      code: 'ZAKAT',
      slug: 'zakat',
      label: 'Zakat',
      description: 'Obligatory annual alms distributed strictly to eligible Zakat recipients.',
      showInNav: true,
      navHref: '/zakat-in-india',
      sortOrder: 1,
      isZakatRingFenced: true,
      requiresRitualProof: false,
      defaultFcraPurposeCode: 'ZAKAT_RELIEF',
      badgeColor: '#14532D',
      isSystemLocked: true,
      isActive: true,
    },
    {
      code: 'QURBANI',
      slug: 'qurbani',
      label: 'Qurbani',
      description: 'Shariah-compliant sacrifice executed in India with Dua & media proof.',
      showInNav: true,
      navHref: '/qurbani-in-india',
      sortOrder: 2,
      isZakatRingFenced: false,
      requiresRitualProof: true,
      defaultFcraPurposeCode: 'RELIGIOUS_HUMANITARIAN_RELIEF',
      badgeColor: '#B45309',
      isSystemLocked: true,
      isActive: true,
    },
    {
      code: 'SADAQAH',
      slug: 'sadaqah',
      label: 'Sadaqah',
      description: 'Voluntary charity supporting direct ground relief and water wells.',
      showInNav: true,
      navHref: '/water-wells-india',
      sortOrder: 3,
      isZakatRingFenced: false,
      requiresRitualProof: false,
      defaultFcraPurposeCode: 'RELIGIOUS_HUMANITARIAN_RELIEF',
      badgeColor: '#15803D',
      isSystemLocked: false,
      isActive: true,
    },
    {
      code: 'AQIQAH',
      slug: 'aqiqah',
      label: 'Aqiqah',
      description: 'Newborn Aqeeqah sacrifice in India with beneficiary Dua and proof.',
      showInNav: false,
      navHref: '/aqiqah-in-india',
      sortOrder: 4,
      isZakatRingFenced: false,
      requiresRitualProof: true,
      defaultFcraPurposeCode: 'RELIGIOUS_HUMANITARIAN_RELIEF',
      badgeColor: '#92400E',
      isSystemLocked: false,
      isActive: true,
    },
    {
      code: 'GENERAL',
      slug: 'general',
      label: 'General Relief',
      description: 'Flexible humanitarian support where ground needs are most urgent.',
      showInNav: true,
      navHref: '/ramadan-in-india',
      sortOrder: 5,
      isZakatRingFenced: false,
      requiresRitualProof: false,
      defaultFcraPurposeCode: 'GENERAL_HUMANITARIAN_RELIEF',
      badgeColor: '#374151',
      isSystemLocked: false,
      isActive: true,
    },
  ];

  for (const tag of defaultFundTags) {
    await prisma.fundTagConfig.upsert({
      where: { code: tag.code },
      update: {
        slug: tag.slug,
        label: tag.label,
        description: tag.description,
        isZakatRingFenced: tag.isZakatRingFenced,
        requiresRitualProof: tag.requiresRitualProof,
        defaultFcraPurposeCode: tag.defaultFcraPurposeCode,
        isSystemLocked: tag.isSystemLocked,
        isActive: true,
      },
      create: tag,
    });
  }

  console.log('Seed completed for Act Foundations.');
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
