    // ============================================================================
    // 5. LOCAL SMART FINANCIAL DETECTORS (100% Offline, Zero Paid/PSD2 APIs)
    //    Detects duplicate charges, silent subscription hikes, recurring candidates,
    //    unusual spend spikes, bank fees, and low-balance/overdraft risks.
    // ============================================================================

    function runSmartFinancialDetectors(baseDate = new Date()) {
      const alerts = [];
      const dismissed = new Set(S?.dismissedDetectors || []);
      const expenses = (S?.expenses || []).slice();
      const incomes = (S?.incomes || []).slice();
      const recurring = (S?.recurring || []).slice();

      const normMerchantKey = (e) => cleanNoteText(e.note || '', catById(e.cat).name).toLowerCase().replace(/\s+/g, ' ').trim();
      const getCents = (e) => typeof e.amount_cents === 'number' ? e.amount_cents : Money.toCents(e.amount || 0);

      // Group expenses by normalized merchant
      const byMerchant = {};
      expenses.forEach(e => {
        const k = normMerchantKey(e);
        if (!k || k.length < 2) return;
        if (!byMerchant[k]) byMerchant[k] = [];
        byMerchant[k].push({ ...e, _cents: getCents(e) });
      });

      // --- DETECTOR 1: Duplicate Charges (< 48 hours, same merchant & exact same cents) ---
      Object.entries(byMerchant).forEach(([k, list]) => {
        if (list.length < 2) return;
        const sorted = list.slice().sort((a, b) => String(a.date).localeCompare(String(b.date)));
        for (let i = 1; i < sorted.length; i++) {
          const prev = sorted[i - 1], cur = sorted[i];
          if (prev._cents !== cur._cents || prev._cents <= 0) continue;
          const d1 = new Date(prev.date + 'T00:00:00');
          const d2 = new Date(cur.date + 'T00:00:00');
          const diffDays = Math.abs((d2 - d1) / 86400000);
          if (diffDays <= 2) {
            const id = `dup_${k}_${cur._cents}_${cur.date}`;
            if (!dismissed.has(id)) {
              alerts.push({
                id,
                type: 'duplicate_charge',
                severity: 'high',
                icon: 'warning',
                title: `Posible cobro duplicado en ${cleanNoteText(cur.note, k)}`,
                body: `Dos cargos idénticos de ${fmt(Money.fromCents(cur._cents))} en menos de 48h (${fmtDay(prev.date)} y ${fmtDay(cur.date)}).`,
                merchant: cleanNoteText(cur.note, k),
                amount_cents: cur._cents
              });
            }
            break;
          }
        }
      });

      // --- DETECTOR 2 & 3: Unregistered Recurring Subscriptions & Silent Price Hikes ---
      Object.entries(byMerchant).forEach(([k, list]) => {
        const byMonth = {};
        list.forEach(e => {
          const mk = String(e.date || '').slice(0, 7);
          if (!byMonth[mk]) byMonth[mk] = [];
          byMonth[mk].push(e);
        });
        const months = Object.keys(byMonth).sort();
        if (months.length < 2) return;

        const latest = byMonth[months[months.length - 1]][0];
        const prev = byMonth[months[months.length - 2]][0];
        const ratio = prev._cents > 0 ? latest._cents / prev._cents : 1;

        // Price hike detector (>= 5% and <= 60% increase on recurring merchant)
        if (ratio >= 1.05 && ratio <= 1.60) {
          const diffCents = latest._cents - prev._cents;
          const id = `hike_${k}_${latest._cents}`;
          if (!dismissed.has(id)) {
            alerts.push({
              id,
              type: 'price_hike',
              severity: 'medium',
              icon: 'trending_up',
              title: `Subida silenciosa en ${cleanNoteText(latest.note, k)}`,
              body: `Pasó de ${fmt(Money.fromCents(prev._cents))} a ${fmt(Money.fromCents(latest._cents))}/mes (+${fmt(Money.fromCents(diffCents))}/mes · +${fmt0(Money.fromCents(diffCents * 12))}/año).`,
              merchant: cleanNoteText(latest.note, k),
              diff_cents: diffCents,
              annual_diff_cents: diffCents * 12
            });
          }
        }

        // Unregistered subscription candidate (similar price ±10% across >= 2 months)
        const alreadyTracked = recurring.some(r => String(r.name || '').toLowerCase().includes(k) || k.includes(String(r.name || '').toLowerCase()));
        if (!alreadyTracked && ratio >= 0.90 && ratio <= 1.10) {
          const day = Math.min(28, Math.max(1, parseInt(String(latest.date || '').slice(8, 10), 10) || 1));
          const id = `subcand_${k}`;
          if (!dismissed.has(id)) {
            alerts.push({
              id,
              type: 'recurring_candidate',
              severity: 'info',
              icon: 'autorenew',
              title: `Suscripción detectada: ${cleanNoteText(latest.note, k)}`,
              body: `Se repite en ${months.length} meses (~${fmt(Money.fromCents(latest._cents))} sobre el día ${day}). ¿La añadimos a tus gastos fijos?`,
              merchant: cleanNoteText(latest.note, k),
              amount_cents: latest._cents,
              cat: latest.cat || 'susc',
              day
            });
          }
        }
      });

      // --- DETECTOR 4: Unusual Spend by Category (z-score > 2.0 or >= 2.5x category mean) ---
      const byCatMap = {};
      expenses.forEach(e => {
        if (!byCatMap[e.cat]) byCatMap[e.cat] = [];
        byCatMap[e.cat].push({ ...e, _cents: getCents(e) });
      });
      Object.entries(byCatMap).forEach(([catId, list]) => {
        if (list.length < 4) return;
        const vals = list.map(x => x._cents);
        const mean = vals.reduce((a, b) => a + b, 0) / vals.length;
        const variance = vals.reduce((a, v) => a + Math.pow(v - mean, 2), 0) / vals.length;
        const std = Math.sqrt(variance);
        const recent = list.slice().sort((a, b) => String(b.date).localeCompare(String(a.date)))[0];
        if (!recent) return;
        const z = std > 0 ? (recent._cents - mean) / std : 0;
        if ((z >= 2.0 && recent._cents >= mean * 2.0) || recent._cents >= mean * 2.8) {
          const id = `unusual_${recent.id}`;
          if (!dismissed.has(id)) {
            alerts.push({
              id,
              type: 'unusual_spend',
              severity: 'info',
              icon: 'insights',
              title: `Gasto inusual en ${catById(catId).name}`,
              body: `${cleanNoteText(recent.note, catById(catId).name)} (${fmt(Money.fromCents(recent._cents))}) es ${(recent._cents / Math.max(1, mean)).toFixed(1)}× tu media habitual (${fmt0(Money.fromCents(Math.round(mean)))}).`,
              expenseId: recent.id,
              amount_cents: recent._cents
            });
          }
        }
      });

      // --- DETECTOR 5: Bank Fees Detected ---
      const feeRows = expenses.filter(e => e.isBankFee || /comisi[oó]n|mantenimiento\s+cuenta/i.test(String(e.note || '') + ' ' + String(e.rawMerchant || '')));
      if (feeRows.length > 0) {
        const feeSumCents = feeRows.reduce((a, e) => a + getCents(e), 0);
        const id = `fees_${feeRows.length}_${feeSumCents}`;
        if (!dismissed.has(id)) {
          alerts.push({
            id,
            type: 'bank_fees',
            severity: 'medium',
            icon: 'account_balance',
            title: `Comisiones bancarias detectadas (${fmt(Money.fromCents(feeSumCents))})`,
            body: `Hemos detectado ${feeRows.length} cargo(s) de comisiones bancarias. A este ritmo pueden suponer ~${fmt0(Money.fromCents(feeSumCents * 12))}/año.`,
            amount_cents: feeSumCents
          });
        }
      }

      // --- DETECTOR 6: Salary Detected -> 50/30/20 Distribution Assistant ---
      const curMk = monthKey(dstr(baseDate));
      const salaryInc = incomes.find(i => (i.cat === 'nomina' || /n[oó]mina|salario/i.test(String(i.source || ''))) && monthKey(i.date) === curMk);
      if (salaryInc) {
        const salCents = getCents(salaryInc);
        const id = `sal503020_${curMk}_${salCents}`;
        if (salCents >= 50000 && !dismissed.has(id)) {
          alerts.push({
            id,
            type: 'salary_503020',
            severity: 'positive',
            icon: 'payments',
            title: `Nómina de ${fmt0(Money.fromCents(salCents))} detectada`,
            body: `Sugerencia 50/30/20: ${fmt0(Money.fromCents(Math.round(salCents * 0.5)))} necesidades · ${fmt0(Money.fromCents(Math.round(salCents * 0.3)))} ocio · ${fmt0(Money.fromCents(Math.round(salCents * 0.2)))} ahorro.`,
            salary_cents: salCents
          });
        }
      }

      // --- DETECTOR 7: Projected Overdraft Warning (Next 7 Days vs Upcoming Recurring) ---
      const todayDay = baseDate.getDate();
      const upcoming7 = recurring.filter(r => {
        const d = Number(r.day || 1);
        const delta = d >= todayDay ? (d - todayDay) : (d + 30 - todayDay);
        return delta >= 0 && delta <= 7 && !recPaidThisMonth(r, curMk);
      });
      const upcoming7Cents = upcoming7.reduce((a, r) => a + Money.toCents(r.amount || 0), 0);
      if (upcoming7Cents > 0) {
        // Use synced bank balance if available, else month balance
        const syncedAccs = (S?.accounts || []).filter(a => !a.archived && typeof a.syncedBalanceCents === 'number');
        const availCents = syncedAccs.length > 0
          ? syncedAccs.reduce((a, x) => a + x.syncedBalanceCents, 0)
          : Money.toCents(monthBalance(curMk));
        if (availCents < upcoming7Cents) {
          const id = `overdraft_${curMk}_${upcoming7Cents}`;
          if (!dismissed.has(id)) {
            alerts.push({
              id,
              type: 'overdraft_risk',
              severity: 'high',
              icon: 'warning',
              title: 'Riesgo de descubierto en los próximos 7 días',
              body: `Llegan ${upcoming7.length} recibo(s) por ${fmt(Money.fromCents(upcoming7Cents))} y tu saldo disponible estimado es ${fmt(Money.fromCents(availCents))}.`,
              upcoming_cents: upcoming7Cents,
              available_cents: availCents
            });
          }
        }
      }

      const order = { high: 0, medium: 1, positive: 2, info: 3 };
      return alerts.sort((a, b) => (order[a.severity] ?? 9) - (order[b.severity] ?? 9));
    }

    function dismissDetectorAlert(alertId) {
      if (!Array.isArray(S.dismissedDetectors)) S.dismissedDetectors = [];
      if (!S.dismissedDetectors.includes(alertId)) S.dismissedDetectors.push(alertId);
      saveLocalState(true);
      renderAllViews();
      showToast('Aviso descartado ✓');
    }

    function acceptDetectedSubscription(alertId, merchant, amountCents, cat, day) {
      if (!Array.isArray(S.recurring)) S.recurring = [];
      S.recurring.push({
        id: uid(),
        name: merchant,
        amount: Money.fromCents(amountCents),
        cat: cat || 'susc',
        day: Math.min(28, Math.max(1, Number(day) || 1)),
        autoCharge: true
      });
      dismissDetectorAlert(alertId);
      showToast(`🔄 ${merchant} añadido a tus suscripciones ✓`);
    }

    function applySalary503020Plan(alertId, salaryCents) {
      const sal = Money.fromCents(salaryCents);
      S.settings.salary = sal;
      S.settings.salaryAuto = true;
      // 50% needs split across hogar/comida/transporte/salud, 30% wants across ocio/compras/susc
      S.budgets = {
        ...S.budgets,
        hogar:      Math.round(sal * 0.25),
        comida:     Math.round(sal * 0.14),
        transporte: Math.round(sal * 0.06),
        salud:      Math.round(sal * 0.05),
        ocio:       Math.round(sal * 0.14),
        compras:    Math.round(sal * 0.10),
        susc:       Math.round(sal * 0.04),
        otros:      Math.round(sal * 0.02)
      };
      dismissDetectorAlert(alertId);
      showToast(`✨ Presupuesto 50/30/20 aplicado sobre ${fmt0(sal)} ✓`);
    }

    /** Compact card for Home when there are pending bank inbox items or high/medium smart detector alerts */
    function renderHomeBankDetectorsCardHtml() {
      const inboxCount = (S?.pendingInbox || []).length;
      const alerts = runSmartFinancialDetectors();
      const topAlert = alerts[0] || null;
      if (inboxCount === 0 && !topAlert) return '';

      const toneCls = topAlert?.severity === 'high'
        ? 'border-l-tertiary bg-tertiary/6'
        : topAlert?.severity === 'medium'
          ? 'border-l-amber-500 bg-amber-500/8'
          : topAlert?.severity === 'positive'
            ? 'border-l-secondary bg-secondary/8'
            : 'border-l-primary bg-primary/5';

      return `
        <section class="bento-card p-4 rounded-3xl border-l-4 ${toneCls} flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div class="flex items-start gap-3 min-w-0">
            <span class="w-10 h-10 rounded-2xl bg-surface-container-lowest border border-outline-variant/30 text-primary flex items-center justify-center flex-shrink-0">
              ${ico(topAlert ? topAlert.icon : 'account_balance', 'text-[20px]')}
            </span>
            <div class="min-w-0">
              ${topAlert ? `
                <div class="flex flex-wrap items-center gap-1.5">
                  <span class="text-[10px] font-extrabold uppercase tracking-wider text-primary">Detector inteligente</span>
                  ${alerts.length > 1 ? `<span class="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-surface-container text-on-surface-variant">+${alerts.length - 1} más</span>` : ''}
                </div>
                <p class="text-sm font-extrabold text-on-surface leading-snug">${esc(topAlert.title)}</p>
                <p class="text-xs text-on-surface-variant mt-0.5">${esc(topAlert.body)}</p>
              ` : `
                <p class="text-sm font-extrabold text-on-surface">📥 Tienes ${inboxCount} movimiento(s) bancario(s) por clasificar</p>
                <p class="text-xs text-on-surface-variant mt-0.5">Clasifícalos en 1 toque para que la app aprenda tus comercios.</p>
              `}
            </div>
          </div>
          <div class="flex flex-wrap items-center gap-2 flex-shrink-0">
            ${inboxCount > 0 ? `
              <button onclick="openPendingInboxModal()" class="px-3 py-1.5 rounded-xl bg-primary text-on-primary text-xs font-extrabold active-scale">
                Clasificar (${inboxCount})
              </button>
            ` : ''}
            ${topAlert?.type === 'recurring_candidate' ? `
              <button data-act="accept-detected-sub" data-alert-id="${esc(topAlert.id)}" data-merchant="${esc(topAlert.merchant)}" data-cents="${topAlert.amount_cents}" data-cat="${esc(topAlert.cat)}" data-day="${topAlert.day}" class="px-3 py-1.5 rounded-xl bg-secondary text-white text-xs font-extrabold active-scale">Añadir fija</button>
            ` : ''}
            ${topAlert?.type === 'salary_503020' ? `
              <button onclick="applySalary503020Plan('${topAlert.id}', ${topAlert.salary_cents})" class="px-3 py-1.5 rounded-xl bg-secondary text-white text-xs font-extrabold active-scale">Aplicar 50/30/20</button>
            ` : ''}
            ${topAlert ? `
              <button onclick="dismissDetectorAlert('${topAlert.id}')" class="px-2.5 py-1.5 rounded-xl bg-surface-container text-on-surface-variant text-xs font-bold active-scale">Entendido</button>
            ` : ''}
            <button onclick="switchMainView('ajustes', 'bancos')" class="px-2.5 py-1.5 rounded-xl bg-surface-container-lowest border border-outline-variant/35 text-on-surface text-xs font-bold active-scale">Ver todo</button>
          </div>
        </section>
      `;
    }
