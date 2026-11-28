    // ============================================================================
    // 6. GOALS & SINKING FUNDS ENGINE (Dated Projections & Slider Simulator)
    // ============================================================================
    function triggerGentleCelebration() {
      try {
        if (S?.settings?.confettiEnabled !== false && typeof confetti === 'function') {
          confetti({ particleCount: 55, spread: 60, origin: { y: 0.65 } });
        }
      } catch (e) {}
    }

    function computeGoalProjection(goal, overrideMonthlyCents = null, baseDate = new Date()) {
      const kind = goal?.kind || 'savings';
      const curMk = monthKey(dstr(baseDate));

      if (kind === 'reduction') {
        const catId = goal.cat || 'ocio';
        const baselineCents = Math.max(100, Money.toCents(goal.baselineAmount || goal.target || 200));
        const reductionPct = Math.max(5, Math.min(80, Number(goal.reductionPct || 20)));
        const maxAllowedCents = Math.round(baselineCents * (1 - reductionPct / 100));
        const spentThisMonthCents = Money.toCents(
          sumExp(monthExpenses(curMk).filter(e => e.cat === catId))
        );
        const savedVsBaselineCents = Math.max(0, baselineCents - spentThisMonthCents);
        const onTrack = spentThisMonthCents <= maxAllowedCents;
        const pct = maxAllowedCents > 0
          ? (onTrack ? Math.min(100, Math.round((1 - (spentThisMonthCents / Math.max(1, baselineCents))) / (reductionPct / 100) * 100)) : Math.max(0, Math.round((maxAllowedCents / Math.max(1, spentThisMonthCents)) * 60)))
          : 100;
        return {
          kind: 'reduction',
          pct: Math.max(0, Math.min(100, pct)),
          targetCents: maxAllowedCents,
          currentCents: spentThisMonthCents,
          baselineCents,
          savedVsBaselineCents,
          onTrack,
          milestones: [25, 50, 75, 100].map(m => ({ pct: m, reached: pct >= m })),
          etaLabel: onTrack ? 'En objetivo este mes ✓' : 'Ritmo algo alto (ajustable)'
        };
      }

      if (kind === 'debt_zero') {
        const p2p = typeof computeP2PMetrics === 'function' ? computeP2PMetrics() : { totalQueDebo: 0 };
        const currentDebtCents = Money.toCents(p2p.totalQueDebo || 0);
        const initialDebtCents = Math.max(currentDebtCents, Money.toCents(goal.initialDebt || goal.target || currentDebtCents || 100));
        const paidCents = Math.max(0, initialDebtCents - currentDebtCents);
        const pct = currentDebtCents <= 0 ? 100 : (initialDebtCents > 0 ? Math.min(99, Math.round((paidCents / initialDebtCents) * 100)) : 0);
        const monthlyCents = overrideMonthlyCents !== null
          ? Math.max(0, Math.round(overrideMonthlyCents))
          : Math.max(1000, Money.toCents(goal.monthlyPlan || 100));
        const monthsNeeded = currentDebtCents <= 0 ? 0 : (monthlyCents > 0 ? Math.ceil(currentDebtCents / monthlyCents) : null);
        let etaDate = null, etaLabel = '¡Libre de deudas! 🎉';
        if (monthsNeeded && monthsNeeded > 0) {
          const dt = new Date(baseDate.getFullYear(), baseDate.getMonth() + monthsNeeded, 1);
          etaDate = dt.getFullYear() + '-' + String(dt.getMonth() + 1).padStart(2, '0');
          etaLabel = dt.toLocaleString('es-ES', { month: 'long', year: 'numeric' });
        }
        return {
          kind: 'debt_zero',
          pct,
          targetCents: initialDebtCents,
          currentCents: paidCents,
          remainingCents: currentDebtCents,
          monthlyRateCents: monthlyCents,
          monthsNeeded,
          etaDate,
          etaLabel,
          milestones: [25, 50, 75, 100].map(m => ({ pct: m, reached: pct >= m }))
        };
      }

      // Default: 'savings' goal
      const targetCents = Math.max(0, Money.toCents(goal.target || 0));
      const savedCents = Math.max(0, Money.toCents(goal.saved || 0));
      const remainingCents = Math.max(0, targetCents - savedCents);
      const pct = targetCents > 0 ? Math.min(100, Math.round((savedCents / targetCents) * 100)) : 0;

      // Determine baseline monthly savings rate
      let monthlyRateCents = overrideMonthlyCents !== null ? Math.max(0, Math.round(overrideMonthlyCents)) : Money.toCents(goal.monthlyPlan || 0);
      if (!(monthlyRateCents > 0)) {
        const net = monthBalance(curMk);
        const autoRate = net > 0 ? Math.max(2500, Math.round(Money.toCents(net) * 0.4)) : 10000;
        monthlyRateCents = autoRate;
      }

      let monthsNeeded = 0;
      let etaDate = null;
      let etaLabel = '¡Meta alcanzada! 🎉';
      if (remainingCents > 0) {
        if (monthlyRateCents > 0) {
          monthsNeeded = Math.ceil(remainingCents / monthlyRateCents);
          const dt = new Date(baseDate.getFullYear(), baseDate.getMonth() + monthsNeeded, 1);
          etaDate = dt.getFullYear() + '-' + String(dt.getMonth() + 1).padStart(2, '0');
          etaLabel = dt.toLocaleString('es-ES', { month: 'long', year: 'numeric' });
        } else {
          monthsNeeded = null;
          etaLabel = 'Define aportación mensual';
        }
      }

      return {
        kind: 'savings',
        pct,
        targetCents,
        currentCents: savedCents,
        remainingCents,
        monthlyRateCents,
        monthsNeeded,
        etaDate,
        etaLabel,
        milestones: [25, 50, 75, 100].map(m => ({ pct: m, reached: pct >= m }))
      };
    }

    /** Record a goal contribution with milestone detection (25/50/75/100%) and gentle celebration */
    function applyGoalContribution(goalId, amountCents) {
      const g = (S.goals || []).find(x => x.id === goalId);
      if (!g || !amountCents) return null;
      const prevPct = g.target > 0 ? Math.floor((g.saved / g.target) * 100) : 0;
      const newSavedCents = Math.max(0, Money.toCents(g.saved || 0) + amountCents);
      g.saved = Money.fromCents(newSavedCents);
      if (amountCents > 0) {
        if (!Array.isArray(g.contributions)) g.contributions = [];
        g.contributions.push({ date: todayStr(), amount_cents: amountCents });
      }
      const nextPct = g.target > 0 ? Math.min(100, Math.floor((g.saved / g.target) * 100)) : 0;

      const crossed = [25, 50, 75, 100].filter(m => prevPct < m && nextPct >= m);
      saveLocalState(true);
      renderAllViews();

      if (crossed.includes(100)) {
        triggerGentleCelebration(`🏆 ¡Meta «${g.name}» completada al 100%!`);
      } else if (crossed.length > 0) {
        const topM = crossed[crossed.length - 1];
        triggerGentleCelebration(`✨ ¡Hito ${topM}% alcanzado en «${g.name}»!`);
      } else {
        showToast(`Meta «${g.name}» actualizada ✓`);
      }
      return { prevPct, nextPct, crossed };
    }

    // ----------------------------------------------------------------------------
    // 6B. ADVANCED GOAL CREATION & INTERACTIVE SLIDER SIMULATOR MODALS
    // ----------------------------------------------------------------------------
    let newGoalDraftKind = 'savings';

    function openAdvancedGoalModal(kind = 'savings') {
      newGoalDraftKind = kind;
      const p2p = typeof computeP2PMetrics === 'function' ? computeP2PMetrics() : { totalQueDebo: 0 };

      openUniversalModal(`
        <div class="flex flex-col gap-3.5">
          <div class="flex items-center justify-between border-b border-outline-variant/25 pb-2.5">
            <h3 class="font-headline-sm text-base font-extrabold text-on-surface">Nueva Meta Inteligente</h3>
            <button onclick="closeUniversalModal()" class="w-9 h-9 rounded-full text-on-surface-variant hover:bg-surface-container flex items-center justify-center">${ico('close', 'text-[18px]')}</button>
          </div>

          <div class="grid grid-cols-3 bg-surface-container p-1 rounded-xl gap-1">
            <button onclick="openAdvancedGoalModal('savings')" class="py-2 rounded-lg text-xs font-extrabold transition ${kind === 'savings' ? 'bg-surface-container-lowest text-primary shadow-xs' : 'text-on-surface-variant'}">🎯 Ahorro</button>
            <button onclick="openAdvancedGoalModal('reduction')" class="py-2 rounded-lg text-xs font-extrabold transition ${kind === 'reduction' ? 'bg-surface-container-lowest text-primary shadow-xs' : 'text-on-surface-variant'}">📉 Reducción</button>
            <button onclick="openAdvancedGoalModal('debt_zero')" class="py-2 rounded-lg text-xs font-extrabold transition ${kind === 'debt_zero' ? 'bg-surface-container-lowest text-primary shadow-xs' : 'text-on-surface-variant'}">🕊️ Deuda 0</button>
          </div>

          ${kind === 'savings' ? `
            <input id="adv-g-name" type="text" placeholder="Ej. Viaje a Japón, Fondo de emergencia..." class="w-full px-3.5 py-2.5 rounded-xl bg-surface-container-low border border-outline-variant/40 text-sm font-bold text-on-surface"/>
            <div class="grid grid-cols-2 gap-2.5">
              <div>
                <label class="text-[10px] font-extrabold uppercase text-on-surface-variant block mb-1">Objetivo (${esc(currencySymbol())})</label>
                <input id="adv-g-target" type="number" step="50" placeholder="2400" class="w-full px-3 py-2 rounded-xl bg-surface-container-low border border-outline-variant/40 text-sm font-extrabold text-on-surface"/>
              </div>
              <div>
                <label class="text-[10px] font-extrabold uppercase text-on-surface-variant block mb-1">Ya ahorrado</label>
                <input id="adv-g-saved" type="number" step="10" value="0" class="w-full px-3 py-2 rounded-xl bg-surface-container-low border border-outline-variant/40 text-sm font-extrabold text-on-surface"/>
              </div>
            </div>
            <div class="grid grid-cols-2 gap-2.5">
              <div>
                <label class="text-[10px] font-extrabold uppercase text-on-surface-variant block mb-1">Aportación mensual</label>
                <input id="adv-g-monthly" type="number" step="10" value="150" class="w-full px-3 py-2 rounded-xl bg-surface-container-low border border-outline-variant/40 text-sm font-extrabold text-on-surface"/>
              </div>
              <div>
                <label class="text-[10px] font-extrabold uppercase text-on-surface-variant block mb-1">Fecha objetivo (opc.)</label>
                <input id="adv-g-deadline" type="date" class="w-full px-3 py-2 rounded-xl bg-surface-container-low border border-outline-variant/40 text-xs font-bold text-on-surface"/>
              </div>
            </div>
          ` : kind === 'reduction' ? `
            <input id="adv-g-name" type="text" placeholder="Ej. Bajar gasto en Restaurantes un 20%" class="w-full px-3.5 py-2.5 rounded-xl bg-surface-container-low border border-outline-variant/40 text-sm font-bold text-on-surface"/>
            <div class="grid grid-cols-2 gap-2.5">
              <div>
                <label class="text-[10px] font-extrabold uppercase text-on-surface-variant block mb-1">Categoría</label>
                <select id="adv-g-cat" class="w-full px-3 py-2 rounded-xl bg-surface-container-low border border-outline-variant/40 text-xs font-bold text-on-surface">
                  ${allCats().map(c => `<option value="${c.id}">${esc(c.name)}</option>`).join('')}
                </select>
              </div>
              <div>
                <label class="text-[10px] font-extrabold uppercase text-on-surface-variant block mb-1">Reducir (%)</label>
                <input id="adv-g-redpct" type="number" min="5" max="70" value="20" class="w-full px-3 py-2 rounded-xl bg-surface-container-low border border-outline-variant/40 text-sm font-extrabold text-on-surface"/>
              </div>
            </div>
            <div>
              <label class="text-[10px] font-extrabold uppercase text-on-surface-variant block mb-1">Gasto mensual habitual actual (${esc(currencySymbol())})</label>
              <input id="adv-g-base" type="number" step="10" value="200" class="w-full px-3 py-2 rounded-xl bg-surface-container-low border border-outline-variant/40 text-sm font-extrabold text-on-surface"/>
            </div>
          ` : `
            <div class="p-3.5 rounded-2xl bg-secondary/10 border border-secondary/25 text-xs text-on-surface">
              Tus deudas activas actuales («Debo»): <strong class="text-secondary">${fmt(p2p.totalQueDebo)}</strong>. Esta meta se actualiza sola cada vez que saldas un pago.
            </div>
            <input id="adv-g-name" type="text" value="Plan Deuda Cero" class="w-full px-3.5 py-2.5 rounded-xl bg-surface-container-low border border-outline-variant/40 text-sm font-bold text-on-surface"/>
            <div class="grid grid-cols-2 gap-2.5">
              <div>
                <label class="text-[10px] font-extrabold uppercase text-on-surface-variant block mb-1">Deuda inicial (${esc(currencySymbol())})</label>
                <input id="adv-g-initdebt" type="number" step="10" value="${Math.max(100, Math.round(p2p.totalQueDebo || 0))}" class="w-full px-3 py-2 rounded-xl bg-surface-container-low border border-outline-variant/40 text-sm font-extrabold text-on-surface"/>
              </div>
              <div>
                <label class="text-[10px] font-extrabold uppercase text-on-surface-variant block mb-1">Pago mensual planificado</label>
                <input id="adv-g-monthly" type="number" step="10" value="100" class="w-full px-3 py-2 rounded-xl bg-surface-container-low border border-outline-variant/40 text-sm font-extrabold text-on-surface"/>
              </div>
            </div>
          `}

          <button onclick="saveAdvancedGoal()" class="w-full py-3 rounded-2xl bg-primary text-on-primary font-extrabold text-sm shadow-sm active-scale">
            Crear meta ✓
          </button>
        </div>
      `);
    }

    function saveAdvancedGoal() {
      const kind = newGoalDraftKind;
      if (!Array.isArray(S.goals)) S.goals = [];

      if (kind === 'reduction') {
        const cat = $('#adv-g-cat')?.value || 'ocio';
        const redPct = Math.max(5, Math.min(70, parseInt($('#adv-g-redpct')?.value || '20', 10)));
        const baseAmt = Math.max(10, parseAmount($('#adv-g-base')?.value || '200'));
        const name = ($('#adv-g-name')?.value || '').trim() || `Reducir ${catById(cat).name} un ${redPct}%`;
        S.goals.push({
          id: uid(),
          kind: 'reduction',
          name,
          cat,
          reductionPct: redPct,
          baselineAmount: baseAmt,
          target: Math.round(baseAmt * (1 - redPct / 100) * 100) / 100,
          saved: 0,
          createdAt: Date.now()
        });
      } else if (kind === 'debt_zero') {
        const name = ($('#adv-g-name')?.value || '').trim() || 'Plan Deuda Cero';
        const initDebt = Math.max(10, parseAmount($('#adv-g-initdebt')?.value || '100'));
        const monthlyPlan = Math.max(10, parseAmount($('#adv-g-monthly')?.value || '100'));
        S.goals.push({
          id: uid(),
          kind: 'debt_zero',
          name,
          initialDebt: initDebt,
          target: initDebt,
          saved: 0,
          monthlyPlan,
          createdAt: Date.now()
        });
      } else {
        const name = ($('#adv-g-name')?.value || '').trim() || 'Nueva meta';
        const target = parseAmount($('#adv-g-target')?.value);
        const saved = parseAmount($('#adv-g-saved')?.value);
        const monthlyPlan = Math.max(0, parseAmount($('#adv-g-monthly')?.value));
        const deadline = $('#adv-g-deadline')?.value || '';
        if (!(target > 0)) { showToast('Indica un importe objetivo mayor que 0'); return; }
        S.goals.push({
          id: uid(),
          kind: 'savings',
          name,
          target,
          saved,
          monthlyPlan,
          deadline,
          contributions: [],
          createdAt: Date.now()
        });
      }

      saveLocalState(true);
      closeUniversalModal();
      renderAllViews();
      showToast('🎯 Meta inteligente creada ✓');
    }

    function openGoalSimulatorModal(goalId, sliderVal = null) {
      const g = (S.goals || []).find(x => x.id === goalId);
      if (!g) return;
      const baseProj = computeGoalProjection(g);
      const curMonthly = Math.max(10, Math.round(Money.fromCents(baseProj.monthlyRateCents || 10000)));
      const simMonthly = sliderVal !== null ? Math.max(10, Number(sliderVal)) : curMonthly;
      const simProj = computeGoalProjection(g, Money.toCents(simMonthly));
      const maxSlider = Math.max(500, Math.round((g.target || 1000) / 2));
      const monthsSaved = (baseProj.monthsNeeded && simProj.monthsNeeded)
        ? baseProj.monthsNeeded - simProj.monthsNeeded
        : 0;

      openUniversalModal(`
        <div class="flex flex-col gap-4">
          <div class="flex items-center justify-between border-b border-outline-variant/25 pb-2.5">
            <div>
              <h3 class="font-headline-sm text-base font-extrabold text-on-surface">Simulador · ${esc(g.name)}</h3>
              <p class="text-[11px] text-on-surface-variant">Mueve el deslizador para ver cuándo llegarás</p>
            </div>
            <button onclick="closeUniversalModal()" class="w-9 h-9 rounded-full text-on-surface-variant hover:bg-surface-container flex items-center justify-center">${ico('close', 'text-[18px]')}</button>
          </div>

          <div class="p-4 rounded-2xl hero-indigo text-white flex flex-col gap-1.5">
            <span class="text-[10px] font-extrabold uppercase tracking-wider text-indigo-100">Fecha estimada con ${fmt0(simMonthly)}/mes</span>
            <p id="goal-sim-eta" class="font-headline-md text-2xl font-extrabold capitalize">${esc(simProj.etaLabel)}</p>
            <p id="goal-sim-delta" class="text-xs text-indigo-100/90">
              ${simProj.remainingCents <= 0
                ? '¡Ya alcanzaste el 100%!'
                : `Te faltan ${fmt(Money.fromCents(simProj.remainingCents))} · ${simProj.monthsNeeded} mes(es)${monthsSaved > 0 ? ` (${monthsSaved} mes(es) antes)` : monthsSaved < 0 ? ` (${Math.abs(monthsSaved)} mes(es) más tarde)` : ''}`}
            </p>
          </div>

          <div class="flex flex-col gap-2">
            <div class="flex items-center justify-between text-xs font-extrabold">
              <span class="text-on-surface-variant">¿Y si aporto al mes...</span>
              <span id="goal-sim-val" class="text-primary text-base tabular-nums">${fmt0(simMonthly)}/mes</span>
            </div>
            <input id="goal-sim-slider" type="range" min="10" max="${maxSlider}" step="10" value="${simMonthly}"
              oninput="updateGoalSimulatorLive('${g.id}', this.value)"
              class="w-full accent-indigo-600 cursor-pointer"/>
            <div class="flex justify-between text-[10px] text-on-surface-variant font-bold">
              <span>${fmt0(10)}/mes</span>
              <span>${fmt0(Math.round(maxSlider / 2))}/mes</span>
              <span>${fmt0(maxSlider)}/mes</span>
            </div>
          </div>

          <!-- 25 / 50 / 75 / 100% Milestones Strip -->
          <div class="grid grid-cols-4 gap-2">
            ${simProj.milestones.map(m => `
              <div class="p-2 rounded-xl text-center border ${m.reached ? 'bg-secondary/15 border-secondary/35 text-secondary' : 'bg-surface-container-low border-outline-variant/30 text-on-surface-variant'}">
                <span class="text-xs font-extrabold block">${m.reached ? '✓' : '○'} ${m.pct}%</span>
              </div>
            `).join('')}
          </div>

          <div class="grid grid-cols-2 gap-2">
            <button onclick="saveGoalMonthlyPlan('${g.id}', Number($('#goal-sim-slider')?.value || ${simMonthly}))" class="py-2.5 px-3 rounded-xl bg-primary text-on-primary font-extrabold text-xs active-scale">
              Fijar ritmo mensual
            </button>
            <button onclick="closeUniversalModal(); openGoalMoveModal('${g.id}', 1)" class="py-2.5 px-3 rounded-xl bg-secondary/15 text-secondary font-extrabold text-xs active-scale">
              + Aportar ahora
            </button>
          </div>
        </div>
      `);
    }

    function updateGoalSimulatorLive(goalId, val) {
      const g = (S.goals || []).find(x => x.id === goalId);
      if (!g) return;
      const monthly = Math.max(10, Number(val || 10));
      const baseProj = computeGoalProjection(g);
      const simProj = computeGoalProjection(g, Money.toCents(monthly));
      const diff = (baseProj.monthsNeeded && simProj.monthsNeeded) ? baseProj.monthsNeeded - simProj.monthsNeeded : 0;

      const valEl = $('#goal-sim-val');
      const etaEl = $('#goal-sim-eta');
      const deltaEl = $('#goal-sim-delta');
      if (valEl) valEl.textContent = `${fmt0(monthly)}/mes`;
      if (etaEl) etaEl.textContent = simProj.etaLabel;
      if (deltaEl) {
        deltaEl.textContent = simProj.remainingCents <= 0
          ? '¡Ya alcanzaste el 100%!'
          : `Te faltan ${fmt(Money.fromCents(simProj.remainingCents))} · ${simProj.monthsNeeded} mes(es)${diff > 0 ? ` (${diff} mes(es) antes ✨)` : diff < 0 ? ` (${Math.abs(diff)} mes(es) más tarde)` : ''}`;
      }
    }

    function saveGoalMonthlyPlan(goalId, monthlyAmount) {
      const g = (S.goals || []).find(x => x.id === goalId);
      if (!g) return;
      g.monthlyPlan = Math.max(10, Number(monthlyAmount || 50));
      saveLocalState(true);
      closeUniversalModal();
      renderAllViews();
      showToast(`Ritmo mensual fijado en ${fmt0(g.monthlyPlan)}/mes ✓`);
    }

    // ----------------------------------------------------------------------------
    // 6C. OPTIONAL SELF-ONLY CHALLENGES ENGINE (Zero Rankings, Zero Guilt)
    // ----------------------------------------------------------------------------

    function renderGamificationHubHtml() {
      const goals = S.goals || [];
      return `
        <div class="flex flex-col gap-4">
          <div class="bento-card p-5 rounded-3xl flex flex-col gap-3.5">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 class="font-headline-sm text-base font-extrabold text-on-surface">Objetivos y Fondos Previstos</h3>
                <p class="text-xs text-on-surface-variant">Metas con proyección por fecha y cuotas prorrateadas (Sinking Funds)</p>
              </div>
              <div class="flex items-center gap-1.5">
                <button onclick="openSinkingFundModal()" class="px-3 py-1.5 rounded-xl bg-primary/12 text-primary text-xs font-extrabold active-scale">+ Fondo previsto</button>
                <button onclick="openAdvancedGoalModal()" class="px-3 py-1.5 rounded-xl bg-primary text-on-primary text-xs font-extrabold active-scale">+ Meta</button>
              </div>
            </div>
            ${goals.length === 0 ? `<p class="text-xs text-on-surface-variant py-3">Sin objetivos aún. Crea una meta de ahorro o un fondo previsto anual.</p>` : `
              <div class="flex flex-col gap-2.5">
                ${goals.map(g => {
                  const p = computeGoalProjection(g);
                  const monthlyRes = typeof computeGoalMonthlyReserveCents === 'function' ? computeGoalMonthlyReserveCents(g) : 0;
                  return `
                    <div class="p-3.5 rounded-2xl bg-surface-container-low flex flex-col gap-2">
                      <div class="flex items-center justify-between gap-2">
                        <div class="min-w-0">
                          <span class="text-sm font-extrabold text-on-surface truncate">${esc(g.name)}</span>
                          ${g.kind === 'sinking' ? '<span class="ml-1.5 text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-primary/12 text-primary">Fondo previsto</span>' : ''}
                          <p class="text-[11px] text-on-surface-variant tabular-nums privacy-val">${fmt(g.saved || 0)} / ${fmt(g.target || 0)} · Cuota ${fmt0(Money.fromCents(monthlyRes))}/mes</p>
                        </div>
                        <span class="text-xs font-extrabold text-secondary tabular-nums">${p.pct}%</span>
                      </div>
                      <div class="w-full h-2 rounded-full bg-surface-container overflow-hidden">
                        <div class="h-full rounded-full bg-primary" style="width:${p.pct}%"></div>
                      </div>
                      <div class="flex items-center gap-1.5">
                        <button onclick="openGoalSimulatorModal('${g.id}')" class="px-2.5 py-1 rounded-lg bg-primary/12 text-primary text-[11px] font-bold">Simular</button>
                        <button onclick="openGoalMoveModal('${g.id}', 1)" class="px-2.5 py-1 rounded-lg bg-secondary/15 text-secondary text-[11px] font-bold">+ Aportar</button>
                        <button onclick="deleteGoal('${g.id}')" class="ml-auto px-2.5 py-1 rounded-lg bg-tertiary/10 text-tertiary text-[11px] font-bold">Borrar</button>
                      </div>
                    </div>`;
                }).join('')}
              </div>
            `}
          </div>
        </div>`;
    }

