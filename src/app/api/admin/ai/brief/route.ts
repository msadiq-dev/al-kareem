import { generateText, getAiConfig } from '../../../../../lib/ai/ai';
import { checkAdminAiGate, recordAiUsage, sanitizeAiErrorMessage, todayKey } from '../../../../../lib/ai/aiStore';
import { buildMetricsSnapshot } from '../../../../../lib/adminStore';
import { apiError, apiOk, handleRouteError } from '../../../../../lib/apiResponse';
import { requireAdmin } from '../../../../../lib/auth';
import { getShopSettingsForServer } from '../../../../../lib/customerStore';
import { collections, requireDb, stripMongoIds } from '../../../../../lib/db';
import { computeDaysLate, formatDatePK, formatRs } from '../../../../../lib/installment';
import { computeLateRiskScore } from '../../../../../lib/risk';
import type { DailyBriefInsight, InstallmentAccount, KistPayment } from '../../../../../types/store';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

export async function POST(req: Request) {
  try {
    const auth = await requireAdmin(req);
    if (!auth.ok) return auth.response;

    const db = await requireDb();
    const cols = collections(db);
    const settings = await getShopSettingsForServer(db);
    const gate = await checkAdminAiGate({
      db,
      settings,
      feature: 'dailyBrief',
      actorId: auth.user.id,
    });
    if (gate.ok === false) {
      return apiError(gate.error, gate.statusCode);
    }

    const [metrics, activeAccDocs, payDocs] = await Promise.all([
      buildMetricsSnapshot(db),
      cols.accounts.find({ status: 'Active' }).toArray(),
      cols.payments.find({}).toArray(),
    ]);
    const activeAccounts = stripMongoIds<InstallmentAccount>(activeAccDocs);
    const allPayments = stripMongoIds<KistPayment>(payDocs);

    const priorityAccounts = activeAccounts
      .map((acc) => {
        const overdue = acc.kists.filter((k) => k.status === 'Overdue');
        const overdueAmount = overdue.reduce(
          (s, k) => s + (k.amount + k.lateFee - k.paidAmount),
          0
        );
        const daysLate = overdue.reduce((m, k) => Math.max(m, computeDaysLate(k.dueDate)), 0);
        const risk = computeLateRiskScore(acc, allPayments);
        return {
          accountNo: acc.accountNo,
          customerName: acc.customerName,
          productName: acc.productName,
          overdueAmount,
          daysLate,
          riskScore: risk.score,
        };
      })
      .filter((item) => item.overdueAmount > 0)
      .sort((a, b) => b.overdueAmount * (b.daysLate + 1) - a.overdueAmount * (a.daysLate + 1))
      .slice(0, 5);

    const start = Date.now();
    const modelFast = getAiConfig().modelFast;
    try {
      const result = await generateText({
        thinkingLevel: 'LOW',
        maxOutputTokens: 350,
        systemInstruction:
          'Write a crisp 3-4 sentence morning action brief for the Al-Sadie shop owner using ONLY these exact numbers: who to call first, proofs to verify, and applications to check.',
        prompt: `Verified morning numbers for Al-Sadie (${formatDatePK(new Date())}):
- Due soon: ${metrics.dueSoonCount} kists (${formatRs(metrics.dueSoonAmount)})
- Overdue: ${metrics.overdueCount} kists (${formatRs(metrics.overdueAmount)})
- Pending payment proofs: ${metrics.pendingProofs}
- Pending applications: ${metrics.pendingApplications}
- Priority overdue accounts: ${JSON.stringify(priorityAccounts)}`,
        timeoutMs: 15_000,
      });

      const insight: DailyBriefInsight = {
        date: todayKey(),
        summary: result.data.trim(),
        metrics: {
          dueTodayCount: metrics.dueSoonCount,
          dueTodayAmount: metrics.dueSoonAmount,
          overdueCount: metrics.overdueCount,
          overdueAmount: metrics.overdueAmount,
          pendingProofs: metrics.pendingProofs,
          pendingApplications: metrics.pendingApplications,
        },
        priorityAccounts,
        generatedAt: new Date().toISOString(),
      };

      await Promise.all([
        cols.aiInsights.replaceOne({ _id: 'daily_brief' }, insight, { upsert: true }),
        recordAiUsage(
          db,
          'daily_brief',
          auth.user.id,
          result.model,
          result.durationMs,
          'ok',
          result.inputTokens,
          result.outputTokens
        ),
      ]);

      return apiOk(insight);
    } catch (err) {
      await recordAiUsage(
        db,
        'daily_brief',
        auth.user.id,
        modelFast,
        Date.now() - start,
        'error',
        0,
        0,
        sanitizeAiErrorMessage(err)
      ).catch(() => {});
      return apiError('Daily brief unavailable right now.', 502);
    }
  } catch (err) {
    return handleRouteError(err);
  }
}
