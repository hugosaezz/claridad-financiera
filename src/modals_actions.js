    // ============================================================================
    // 14. MODALS, SHEETS, MULTI-USER AUTH, SUPABASE CRUD & WHATSAPP ACTIONS
    // ============================================================================
    function openUniversalModal(html) {
      const modal = $('#universal-modal');
      const box = $('#universal-modal-box');
      if (!modal || !box) return;
      box.innerHTML = html;
      modal.classList.remove('hidden');
    }

    function closeUniversalModal() {
      const modal = $('#universal-modal');
      if (modal) modal.classList.add('hidden');
      stopVoiceRecognition();
      if (typeof stopCompoundVoiceListen === 'function') stopCompoundVoiceListen();
    }

    let quickAddMode = 'exp';
    let quickAddCat = 'comida';

    function populateQuickAddInvestments() {
      const sel = $('#qa-inv-target');
      if (!sel) return;
      const list = (S?.investments || []).filter(i => i && !i.archived);
      if (list.length === 0) {
        sel.innerHTML = `<option value="__default__">Mi Cartera (Fondos / ETF)</option>`;
      } else {
        sel.innerHTML = list.map(i => `<option value="${esc(i.id)}">${esc(i.name)} (${esc(investmentKindById(i.kind).name)})</option>`).join('');
      }
    }

    function selectQuickAddMode(mode) {
      quickAddMode = ['exp', 'inv', 'inc'].includes(mode) ? mode : 'exp';
      haptic('selection');
      $$('.qa-mode-btn').forEach(btn => {
        const active = btn.dataset.qaMode === quickAddMode;
        btn.className = active
          ? 'qa-mode-btn py-2 rounded-xl text-xs font-extrabold bg-surface-container-lowest text-primary shadow-xs transition'
          : 'qa-mode-btn py-2 rounded-xl text-xs font-bold text-on-surface-variant transition';
      });
      $('#qa-cat-pills')?.classList.toggle('hidden', quickAddMode !== 'exp');
      $('#qa-cat-pills')?.classList.toggle('flex', quickAddMode === 'exp');
      $('#qa-inv-wrap')?.classList.toggle('hidden', quickAddMode !== 'inv');
      $('#qa-inv-wrap')?.classList.toggle('flex', quickAddMode === 'inv');
      $('#qa-inc-wrap')?.classList.toggle('hidden', quickAddMode !== 'inc');
      $('#qa-inc-wrap')?.classList.toggle('flex', quickAddMode === 'inc');
      if (quickAddMode === 'inv') populateQuickAddInvestments();
      const btn = $('#qa-submit-btn');
      if (btn) {
        btn.textContent = quickAddMode === 'inv' ? 'Registrar aportación' : (quickAddMode === 'inc' ? 'Guardar ingreso' : 'Guardar gasto');
        btn.className = quickAddMode === 'inv'
          ? 'w-full py-3.5 rounded-2xl bg-secondary text-on-secondary font-extrabold text-sm shadow-sm transition active-scale'
          : (quickAddMode === 'inc'
            ? 'w-full py-3.5 rounded-2xl bg-secondary text-on-secondary font-extrabold text-sm shadow-sm transition active-scale'
            : 'w-full py-3.5 rounded-2xl bg-primary text-on-primary font-extrabold text-sm shadow-sm hover:bg-primary-container transition active-scale');
      }
    }

    function selectQuickAddCat(catId) {
      quickAddCat = catId || 'comida';
      haptic('selection');
      $$('.qa-cat-btn').forEach(btn => {
        const active = btn.dataset.qaCat === quickAddCat;
        btn.className = active
          ? 'qa-cat-btn px-3 py-1.5 rounded-full text-xs font-extrabold bg-primary text-on-primary flex-shrink-0 transition active-scale'
          : 'qa-cat-btn px-3 py-1.5 rounded-full text-xs font-bold bg-surface-container-low text-on-surface-variant flex-shrink-0 transition active-scale';
      });
    }

    async function submitQuickAddFast() {
      const amtInput = $('#qa-amount');
      const noteInput = $('#qa-note');
      const amountCents = Money.toCents(parseAmount(amtInput?.value));
      if (!(amountCents > 0)) {
        amtInput?.focus();
        showToast('Introduce un importe válido');
        return;
      }
      const note = (noteInput?.value || '').trim();
      const baseCur = S?.settings?.currency || 'EUR';

      if (quickAddMode === 'inv') {
        if (!Array.isArray(S.investments)) S.investments = [];
        if (!Array.isArray(S.investmentTransfers)) S.investmentTransfers = [];
        let invId = $('#qa-inv-target')?.value || '__default__';
        if (invId === '__default__' || !S.investments.some(x => x.id === invId)) {
          const defInv = {
            id: 'inv_' + uid(), name: 'Mi Cartera (ETF)', kind: 'etf', account_id: '', currency: baseCur,
            dca_monthly_cents: 0, dca_day: 5, dca_auto: false, current_value_cents: null, last_valued_at: null, color: '#1F5EFF', archived: false
          };
          S.investments.push(defInv);
          invId = defInv.id;
          saveLocalState(true);
        }
        const tx = {
          id: 'itx_' + uid(), db_id: null, investment_id: invId, from_account_id: 'acc_main',
          kind: 'deposit', amount_cents: amountCents, amount_base_cents: amountCents, currency: baseCur,
          date: todayStr(), note: note || 'Aportación mensual', autoDcaId: '', ts: Date.now()
        };
        S.investmentTransfers.push(tx);
        if (amtInput) amtInput.value = '';
        if (noteInput) noteInput.value = '';
        closeQuickActionSheet();
        viewMk = monthKey(tx.date);
        haptic('success');
        renderAllViews();
        await dbUpsertPersonalInvestment(tx);
        showToast(`Invertido: ${fmt(Money.fromCents(amountCents))} (no suma como gasto)`, 'Deshacer', async () => {
          await dbDeletePersonalInvestment(tx.id);
          renderAllViews();
          showToast('Aportación deshecha ✓');
        }, 5000);
        return;
      }

      if (quickAddMode === 'inc') {
        const incCat = $('#qa-inc-cat')?.value || 'extra';
        const newInc = enrichTransactionMoney({
          id: uid(), amount_cents: amountCents, amount: Money.fromCents(amountCents),
          cat: incCat, source: note || incById(incCat).name, note: '', date: todayStr()
        }, 'inc');
        S.incomes.push(newInc);
        if (amtInput) amtInput.value = '';
        if (noteInput) noteInput.value = '';
        closeQuickActionSheet();
        viewMk = monthKey(newInc.date);
        haptic('success');
        renderAllViews();
        await dbUpsertPersonalIncome(newInc);
        showToast(`Ingreso guardado: +${fmt(newInc.amount)}`, 'Deshacer', async () => {
          await dbDeletePersonalIncome(newInc.id);
          renderAllViews();
          showToast('Ingreso deshecho ✓');
        }, 5000);
        return;
      }

      const autoCat = note ? applyRule(note) : null;
      const cat = autoCat || quickAddCat || 'comida';
      const newExp = enrichTransactionMoney({
        id: uid(),
        amount_cents: amountCents,
        amount: Money.fromCents(amountCents),
        cat,
        method: 'tarjeta',
        note: note || catById(cat).name,
        date: todayStr(),
        tripId: '',
        refund: false,
        ts: Date.now()
      }, 'exp');

      S.expenses.push(newExp);
      if (amtInput) amtInput.value = '';
      if (noteInput) noteInput.value = '';
      closeQuickActionSheet();
      viewMk = monthKey(newExp.date);
      haptic('success');
      renderAllViews();
      await dbUpsertPersonalExpense(newExp);
      showToast(
        `Gasto guardado: −${fmt(newExp.amount)} (${catById(cat).name})`,
        'Deshacer',
        async () => {
          await dbDeletePersonalExpense(newExp.id);
          renderAllViews();
          showToast('Gasto deshecho ✓');
        },
        5000
      );
    }

    function openQuickActionSheet(defaultMode = 'exp') {
      const sheet = $('#quick-action-sheet');
      if (!sheet) return;
      selectQuickAddMode(defaultMode);
      selectQuickAddCat(quickAddCat || 'comida');
      const presetsWrap = $('#quick-sheet-presets');
      if (presetsWrap) {
        const list = (S && Array.isArray(S.quickPresets)) ? S.quickPresets : [];
        if (list.length > 0) {
          presetsWrap.classList.remove('hidden');
          presetsWrap.classList.add('flex');
          presetsWrap.innerHTML = `
            <span class="text-[10px] font-extrabold uppercase tracking-wider text-on-surface-variant">Atajos en 1 toque</span>
            <div class="flex items-center gap-2 overflow-x-auto custom-scroll pb-0.5">
              ${list.map(qp => `
                <button onclick="closeQuickActionSheet(); triggerQuickPresetExpense('${qp.id}')" class="px-3 py-1.5 rounded-xl bg-surface-container-low hover:bg-surface-container border border-outline-variant/35 flex items-center gap-1.5 flex-shrink-0 text-xs font-bold text-on-surface active-scale">
                  <span>${esc(qp.emoji || '💸')}</span>
                  <span>${esc(qp.label)}</span>
                  <span class="text-primary font-extrabold tabular-nums privacy-val">${fmt(qp.amount)}</span>
                </button>
              `).join('')}
            </div>
          `;
        } else {
          presetsWrap.classList.add('hidden');
          presetsWrap.classList.remove('flex');
        }
      }
      sheet.classList.remove('hidden');
      setTimeout(() => $('#qa-amount')?.focus(), 120);
    }
    function closeQuickActionSheet() {
      $('#quick-action-sheet')?.classList.add('hidden');
    }

    function showToast(msg, actionLabel = null, actionFn = null, durationMs = null) {
      let t = $('#claridad-toast');
      if (!t) {
        t = document.createElement('div');
        t.id = 'claridad-toast';
        t.setAttribute('role', 'status');
        t.setAttribute('aria-live', 'polite');
        t.className = 'fixed left-1/2 -translate-x-1/2 bottom-24 z-50 bg-inverse-surface text-inverse-on-surface px-4 py-2.5 rounded-2xl font-label-md text-xs font-bold shadow-2xl border border-white/10 transition-all duration-200 opacity-0 flex items-center gap-3 max-w-[92vw]';
        document.body.appendChild(t);
      }
      t.innerHTML = `<span class="truncate">${esc(msg)}</span>` + (actionLabel ? `<button id="toast-action-btn" class="px-2.5 py-1 rounded-lg bg-primary text-white text-[11px] font-extrabold flex-shrink-0 active-scale">${esc(actionLabel)}</button>` : '');
      t.style.pointerEvents = actionLabel ? 'auto' : 'none';
      if (actionLabel && typeof actionFn === 'function') {
        const btn = t.querySelector('#toast-action-btn');
        if (btn) btn.onclick = () => {
          clearTimeout(t._timer);
          t.classList.remove('opacity-100');
          t.classList.add('opacity-0');
          t.style.pointerEvents = 'none';
          actionFn();
        };
      }
      t.classList.remove('opacity-0');
      t.classList.add('opacity-100');
      clearTimeout(t._timer);
      const waitMs = durationMs || (actionLabel ? 5000 : 2800);
      t._timer = setTimeout(() => {
        t.classList.remove('opacity-100');
        t.classList.add('opacity-0');
        t.style.pointerEvents = 'none';
      }, waitMs);
    }

    function toggleTheme() {
      haptic('selection');
      const html = document.documentElement;
      const isDark = html.classList.toggle('dark');
      html.classList.toggle('light', !isDark);
      localStorage.setItem('theme', isDark ? 'dark' : 'light');
      const metaTheme = $('#meta-theme-color');
      if (metaTheme) metaTheme.setAttribute('content', isDark ? '#0b0f19' : '#f6f7fb');
      if (typeof window.claridadSetNativeTheme === 'function') window.claridadSetNativeTheme(isDark);
      if (S && S.settings) {
        S.settings.dark = isDark;
        saveLocalState(!!loggedUserId);
      }
    }

    function initTheme() {
      const saved = localStorage.getItem('theme');
      const prefersDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
      const isDark = saved ? saved === 'dark' : (S?.settings?.dark || prefersDark);
      const html = document.documentElement;
      html.classList.toggle('dark', isDark);
      html.classList.toggle('light', !isDark);
      const metaTheme = $('#meta-theme-color');
      if (metaTheme) metaTheme.setAttribute('content', isDark ? '#0b0f19' : '#f6f7fb');
      if (typeof window.claridadSetNativeTheme === 'function') window.claridadSetNativeTheme(isDark);
    }

    // Notifications Drawer
    function toggleNotificationsDrawer() {
      const dr = $('#notifications-drawer');
      if (!dr) return;
      const isHidden = dr.classList.toggle('hidden');
      if (!isHidden) renderNotificationsDrawerContent();
    }

    function renderNotificationsDrawerContent() {
      if (typeof renderSmartNotificationsDrawer === 'function') {
        renderSmartNotificationsDrawer();
        return;
      }
      const box = $('#notifications-content');
      if (!box) return;

      const pendingPayments = sbMovimientos.filter(m => m.tipo === 'pago' && m.estado === 'pendiente');
      const overdueP2P = (S.debts || []).filter(d => !d.settled && d.type === 'owed' && d.due && d.due < todayStr());
      const refunds = (S.expenses || []).filter(e => e.refund);
      const expiringWarranties = typeof getExpiringWarranties === 'function' ? getExpiringWarranties(30) : [];
      const expiringBanks = typeof getExpiringBankConnections === 'function' ? getExpiringBankConnections(7) : [];
      const criticalDetectors = typeof runSmartFinancialDetectors === 'function'
        ? runSmartFinancialDetectors().filter(a => a.severity === 'high')
        : [];

      let html = '';

      if (needsLocalBackupReminder()) {
        html += `<div class="text-[11px] font-extrabold uppercase text-amber-600 tracking-wider">Copia de seguridad local</div>`;
        html += `
          <div class="p-3.5 rounded-2xl bg-amber-500/10 border border-amber-500/30 flex items-center justify-between gap-2">
            <div>
              <p class="font-label-lg text-sm font-bold text-on-surface">Hace 30 días que no exportas copia</p>
              <p class="text-xs text-on-surface-variant">1 toque y tus datos locales quedan a salvo.</p>
            </div>
            <button onclick="exportBackupJSON(); renderNotificationsDrawerContent()" class="px-3 py-1.5 rounded-xl bg-amber-500 text-white text-xs font-extrabold flex-shrink-0">Exportar</button>
          </div>`;
      }

      if (isAdmin && pendingPayments.length > 0) {
        html += `<div class="text-[11px] font-extrabold uppercase text-amber-600 tracking-wider mt-1">Pagos pendientes de confirmar</div>`;
        pendingPayments.forEach(p => {
          const u = sbGlobalUsers.find(x => Number(x.id) === Number(p.usuario_id));
          const uName = u ? u.nombre : 'Miembro';
          html += `
            <div class="p-3.5 rounded-2xl bg-amber-500/10 border border-amber-500/30 flex flex-col gap-2.5">
              <div class="flex justify-between items-start">
                <div>
                  <p class="font-label-lg text-sm font-bold text-on-surface">${esc(uName)} notificó un pago</p>
                  <p class="text-xs text-on-surface-variant">${p.created_at ? fmtDay(p.created_at.slice(0, 10)) : 'Hoy'}</p>
                </div>
                <span class="font-headline-sm text-base font-extrabold text-secondary privacy-val">+${fmt(p.monto)}</span>
              </div>
              <div class="grid grid-cols-2 gap-2">
                <button onclick="rechazarPagoSupabase(${p.id})" class="py-1.5 rounded-xl bg-surface-container text-on-surface-variant font-bold text-xs hover:bg-tertiary/15 hover:text-tertiary transition">Rechazar</button>
                <button onclick="aprobarPagoSupabase(${p.id}, ${p.usuario_id}, ${p.monto})" class="py-1.5 rounded-xl bg-secondary text-white font-bold text-xs hover:opacity-90 transition">Confirmar cobro</button>
              </div>
            </div>`;
        });
      }

      if (overdueP2P.length > 0) {
        html += `<div class="text-[11px] font-extrabold uppercase text-tertiary tracking-wider mt-2">Préstamos P2P con plazo vencido</div>`;
        overdueP2P.forEach(d => {
          html += `
            <div class="p-3.5 rounded-2xl bg-tertiary/10 border border-tertiary/25 flex items-center justify-between gap-2">
              <div>
                <p class="font-label-lg text-sm font-bold text-on-surface">${esc(d.person)} (${fmt(d.amount)})</p>
                <p class="text-xs text-on-surface-variant">${esc(d.note)} • Venció ${fmtDay(d.due)}</p>
              </div>
              <button data-act="whatsapp-claim" data-person="${esc(d.person)}" data-amount="${d.amount}" data-note="${esc(d.note)}" class="px-3 py-1.5 rounded-xl bg-tertiary text-white text-xs font-bold">Recordar</button>
            </div>`;
        });
      }

      if (refunds.length > 0) {
        html += `<div class="text-[11px] font-extrabold uppercase text-primary tracking-wider mt-2">Devoluciones por cobrar</div>`;
        refunds.forEach(e => {
          html += `
            <div class="p-3.5 rounded-2xl bg-surface-container-low border border-outline-variant/40 flex items-center justify-between gap-2">
              <div>
                <p class="font-label-lg text-sm font-bold text-on-surface">${esc(cleanNoteText(e.note, 'Compra'))}</p>
                <p class="text-xs text-on-surface-variant">${fmtDay(e.date)} • ${fmt(e.amount)}</p>
              </div>
              <button onclick="markExpenseRefunded('${e.id}'); renderNotificationsDrawerContent()" class="px-3 py-1.5 rounded-xl bg-secondary/15 text-secondary text-xs font-bold">✓ Cobrado</button>
            </div>`;
        });
      }

      if (expiringWarranties.length > 0) {
        html += `<div class="text-[11px] font-extrabold uppercase text-secondary tracking-wider mt-2">Garantías próximas a caducar</div>`;
        expiringWarranties.forEach(w => {
          html += `
            <div class="p-3.5 rounded-2xl bg-secondary/10 border border-secondary/25 flex items-center justify-between gap-2">
              <div>
                <p class="font-label-lg text-sm font-bold text-on-surface">🛡️ ${esc(w.store_name)} (${fmt(Money.fromCents(w.total_cents))})</p>
                <p class="text-xs text-on-surface-variant">Garantía vence el ${esc(w.warranty_until)} (quedan ${w.daysLeft} días)</p>
              </div>
              <button onclick="toggleNotificationsDrawer(); openReceiptDetailModal('${w.id}')" class="px-3 py-1.5 rounded-xl bg-secondary text-white text-xs font-bold flex-shrink-0">Ver ticket</button>
            </div>`;
        });
      }

      if (criticalDetectors.length > 0) {
        html += `<div class="text-[11px] font-extrabold uppercase text-tertiary tracking-wider mt-2">Alertas inteligentes</div>`;
        criticalDetectors.forEach(a => {
          html += `
            <div class="p-3.5 rounded-2xl bg-tertiary/10 border border-tertiary/25 flex items-center justify-between gap-2">
              <div>
                <p class="font-label-lg text-sm font-bold text-on-surface">${esc(a.title)}</p>
                <p class="text-xs text-on-surface-variant">${esc(a.body)}</p>
              </div>
              <button onclick="dismissDetectorAlert('${a.id}'); renderNotificationsDrawerContent()" class="px-3 py-1.5 rounded-xl bg-tertiary text-white text-xs font-bold flex-shrink-0">OK</button>
            </div>`;
        });
      }

      if (expiringBanks.length > 0) {
        html += `<div class="text-[11px] font-extrabold uppercase text-amber-600 tracking-wider mt-2">Renovación PSD2 (90 días)</div>`;
        expiringBanks.forEach(b => {
          html += `
            <div class="p-3.5 rounded-2xl bg-amber-500/10 border border-amber-500/30 flex items-center justify-between gap-2">
              <div>
                <p class="font-label-lg text-sm font-bold text-on-surface">🏦 ${esc(b.bankName)} (${esc(b.ibanMasked || 'PSD2')})</p>
                <p class="text-xs text-on-surface-variant">${b.daysLeft <= 0 ? 'Consentimiento caducado' : `Caduca en ${b.daysLeft} día(s)`}</p>
              </div>
              <button onclick="toggleNotificationsDrawer(); openConnectBankModal()" class="px-3 py-1.5 rounded-xl bg-amber-500 text-white text-xs font-bold flex-shrink-0">Renovar</button>
            </div>`;
        });
      }

      if (!html) {
        html = `
          <div class="p-8 text-center flex flex-col items-center gap-2 text-on-surface-variant">
            <span class="w-12 h-12 rounded-2xl bg-secondary/12 text-secondary flex items-center justify-center">${ico('notifications_off', 'text-[24px]')}</span>
            <p class="font-extrabold text-sm text-on-surface">Todo tranquilo por aquí 🌤</p>
            <p class="text-xs">No hay avisos ni pagos pendientes ahora mismo.</p>
          </div>`;
      }

      box.innerHTML = html;
    }

    // ============================================================================
    // 15. MULTI-USER LOGIN, SELF-REGISTRATION & ACCOUNT SWITCHING (Supabase)
    // ============================================================================
    function openProfileOrLogin(defaultRegisterTab = false) {
      const myUser = sbGlobalUsers.find(u => Number(u.id) === Number(loggedUserId));
      const userOptions = sbGlobalUsers.map(u => {
        const isH = u.nombre.toLowerCase() === 'hugo';
        return `<option value="${u.id}" ${Number(u.id) === Number(loggedUserId) ? 'selected' : ''}>${isH ? '👑 ' : '👤 '}${esc(u.nombre)}${isH ? ' (Super Admin)' : ''}</option>`;
      }).join('');

      openUniversalModal(`
        <div class="flex flex-col gap-4">
          <div class="flex items-center justify-between pb-2 border-b border-outline-variant/25">
            <div class="flex items-center gap-2.5">
              <span class="w-10 h-10 rounded-full bg-primary text-on-primary font-extrabold flex items-center justify-center">${isAdmin ? '👑' : initials(myUser?.nombre || 'U')}</span>
              <div>
                <h3 class="font-headline-sm text-base font-extrabold text-on-surface">${myUser ? `Cuenta activa: ${esc(myUser.nombre)}` : 'Acceso Multi-Usuario'}</h3>
                <p class="text-xs text-on-surface-variant">Cada usuario tiene su propio registro de Control Mensual y Deudas</p>
              </div>
            </div>
            <button onclick="closeUniversalModal()" class="p-1 rounded-full text-on-surface-variant hover:bg-surface-container">${ico('close', 'text-[19px]')}</button>
          </div>

          <!-- Tabs: Iniciar Sesión vs Crear Cuenta Nueva -->
          <div class="grid grid-cols-2 bg-surface-container p-1 rounded-xl gap-1">
            <button type="button" id="auth-tab-login" onclick="switchAuthModalTab('login')" class="py-2 rounded-lg text-xs font-extrabold transition ${!defaultRegisterTab ? 'bg-surface-container-lowest text-primary shadow-xs' : 'text-on-surface-variant'}">
              Entrar con mi usuario
            </button>
            <button type="button" id="auth-tab-register" onclick="switchAuthModalTab('register')" class="py-2 rounded-lg text-xs font-extrabold transition ${defaultRegisterTab ? 'bg-surface-container-lowest text-primary shadow-xs' : 'text-on-surface-variant'}">
              + Crear cuenta nueva
            </button>
          </div>

          <!-- Login Existing User Box -->
          <div id="auth-box-login" class="${defaultRegisterTab ? 'hidden' : 'flex'} p-4 rounded-2xl bg-surface-container-low flex-col gap-3">
            <label class="text-xs font-extrabold uppercase text-on-surface-variant">Selecciona tu usuario (${sbGlobalUsers.length} registrados)</label>
            <select id="modal-login-user" class="w-full px-3.5 py-2.5 rounded-xl bg-surface-container-lowest border border-outline-variant/40 text-sm font-bold text-on-surface">
              ${userOptions}
            </select>
            <div>
              <label class="text-[11px] font-bold text-on-surface-variant block mb-1">Tu contraseña / PIN</label>
              <input id="modal-login-pin" type="password" placeholder="Introduce tu contraseña / PIN" onkeypress="if(event.key==='Enter') performSupabaseLogin()" class="w-full px-3.5 py-2.5 rounded-xl bg-surface-container-lowest border border-outline-variant/40 text-sm font-bold text-on-surface"/>
            </div>
            <button onclick="performSupabaseLogin()" class="w-full py-2.5 rounded-xl bg-primary text-on-primary font-label-lg text-sm font-bold hover:bg-primary-container transition active-scale">
              Entrar a mi Registro Personal
            </button>
          </div>

          <!-- Register New User Box -->
          <div id="auth-box-register" class="${defaultRegisterTab ? 'flex' : 'hidden'} p-4 rounded-2xl bg-surface-container-low flex-col gap-3">
            <label class="text-xs font-extrabold uppercase text-secondary">Crear nuevo usuario en Supabase</label>
            <div>
              <label class="text-[11px] font-bold text-on-surface-variant block mb-1">Tu nombre o alias</label>
              <input id="modal-reg-name" type="text" placeholder="Ej. Martín, Elena, Marcos..." class="w-full px-3.5 py-2.5 rounded-xl bg-surface-container-lowest border border-outline-variant/40 text-sm font-bold text-on-surface"/>
            </div>
            <div class="grid grid-cols-2 gap-2.5">
              <div>
                <label class="text-[11px] font-bold text-on-surface-variant block mb-1">Elige tu PIN / Clave</label>
                <input id="modal-reg-pin" type="password" placeholder="Ej. 1234" class="w-full px-3.5 py-2.5 rounded-xl bg-surface-container-lowest border border-outline-variant/40 text-sm font-bold text-on-surface"/>
              </div>
              <div>
                <label class="text-[11px] font-bold text-on-surface-variant block mb-1">Nómina mensual (€ opc.)</label>
                <input id="modal-reg-salary" type="number" step="50" placeholder="Ej. 1600" class="w-full px-3.5 py-2.5 rounded-xl bg-surface-container-lowest border border-outline-variant/40 text-sm font-bold text-on-surface"/>
              </div>
            </div>
            <label class="flex items-center gap-2 text-xs font-bold text-on-surface cursor-pointer">
              <input id="modal-reg-join-general" type="checkbox" checked class="w-4 h-4 rounded text-primary"/>
              Unirme también al grupo General en Supabase
            </label>
            <button onclick="registerNewSupabaseAccount()" class="w-full py-2.5 rounded-xl bg-secondary text-on-secondary font-label-lg text-sm font-bold hover:opacity-95 transition active-scale">
              Crear mi Cuenta y Entrar
            </button>
          </div>

          ${loggedUserId ? `
            <div class="p-3.5 rounded-2xl border border-outline-variant/30 flex flex-col gap-2">
              <label class="text-[11px] font-extrabold uppercase text-on-surface-variant">Cambiar PIN de ${esc(myUser?.nombre || 'mi cuenta')}</label>
              <div class="flex gap-2">
                <input id="modal-new-pin" type="password" placeholder="Nuevo PIN" class="flex-1 px-3 py-1.5 rounded-xl bg-surface-container-low border border-outline-variant/40 text-xs text-on-surface"/>
                <button onclick="updateMySupabasePin()" class="px-3.5 py-1.5 rounded-xl bg-surface-container-high text-on-surface text-xs font-bold hover:bg-primary hover:text-on-primary transition">Actualizar PIN</button>
              </div>
              <button onclick="logoutCurrentUserSession()" class="mt-1 w-full py-2 rounded-xl bg-tertiary/10 hover:bg-tertiary/20 text-tertiary text-xs font-extrabold transition flex items-center justify-center gap-1.5">
                ${ico('logout', 'text-[15px]')}
                Cerrar sesión (pasar a Modo local)
              </button>
            </div>
          ` : ''}
        </div>
      `);
    }

    function switchAuthModalTab(tab) {
      const isReg = tab === 'register';
      $('#auth-box-login')?.classList.toggle('hidden', isReg);
      $('#auth-box-login')?.classList.toggle('flex', !isReg);
      $('#auth-box-register')?.classList.toggle('hidden', !isReg);
      $('#auth-box-register')?.classList.toggle('flex', isReg);
      const bLog = $('#auth-tab-login');
      const bReg = $('#auth-tab-register');
      if (bLog && bReg) {
        bLog.className = `py-2 rounded-lg text-xs font-extrabold transition ${!isReg ? 'bg-surface-container-lowest text-primary shadow-xs' : 'text-on-surface-variant'}`;
        bReg.className = `py-2 rounded-lg text-xs font-extrabold transition ${isReg ? 'bg-surface-container-lowest text-primary shadow-xs' : 'text-on-surface-variant'}`;
      }
    }

    async function performSupabaseLogin() {
      const userId = $('#modal-login-user')?.value;
      const pin = ($('#modal-login-pin')?.value || '').trim();
      if (!userId) return;

      const user = sbGlobalUsers.find(u => String(u.id) === String(userId));
      if (!user) return;
      const isHugo = user.nombre.toLowerCase().trim() === 'hugo';
      const userPass = (user.password || '0000').trim();

      if (!pin) {
        alert(`Introduce la contraseña / PIN de ${user.nombre}.`);
        return;
      }

      const valid = await verifySecretHash(pin, userPass, 'user_' + user.id, true);

      if (!valid) {
        alert(`Contraseña / PIN incorrecto para ${user.nombre}.`);
        return;
      }

      // Transparently upgrade legacy plaintext / SHA-256 / FNV password to salted PBKDF2-SHA256
      if (!userPass.startsWith('pbkdf2:') && !userPass.startsWith('sha256_iter:') && supabaseClient) {
        const upgradedHash = await hashSecretPBKDF2(pin);
        supabaseClient.from('usuarios').update({ password: upgradedHash }).eq('id', user.id).then(() => {});
      }

      logAuditEvent('auth_login', 'session', user.nombre);
      await switchToUserSession(Number(user.id), isHugo);
      closeUniversalModal();
    }

    async function logoutCurrentUserSession() {
      loggedUserId = null;
      isAdmin = false;
      storageMode = 'local';
      localStorage.removeItem('logged_user_id');
      localStorage.removeItem('is_admin');
      localStorage.setItem('claridad_storage_mode', 'local');
      activeMainView = 'inicio';
      activeP2PTab = 'balance';
      loadLocalStateForCurrentUser();
      closeUniversalModal();
      showToast("Sesión cerrada • Ahora estás en 💾 Modo local");
      renderAllViews();
    }

    async function quickSwitchToUser(uidNum) {
      if (!isAdmin) return;
      const user = sbGlobalUsers.find(u => Number(u.id) === Number(uidNum));
      if (!user) return;
      const isHugo = user.nombre.toLowerCase().trim() === 'hugo';
      await switchToUserSession(Number(user.id), isHugo);
    }

    async function switchToUserSession(uidNum, adminFlag) {
      if (loggedUserId && S) {
        saveLocalState(true);
      }
      loggedUserId = Number(uidNum);
      isAdmin = !!adminFlag;
      storageMode = 'cloud';
      localStorage.setItem('logged_user_id', String(loggedUserId));
      localStorage.setItem('is_admin', isAdmin ? 'true' : 'false');
      localStorage.setItem('claridad_storage_mode', 'cloud');
      activeMainView = 'inicio';
      activeP2PTab = 'balance';

      loadLocalStateForCurrentUser();
      await cargarDatosSupabase(true);
      if (window.__resumeOnboardingAfterAuth) {
        window.__resumeOnboardingAfterAuth = false;
        onboardingDraft.mode = 'cloud';
        onboardingStep = 2;
        renderOnboardingStep();
      }
    }

    async function registerNewSupabaseAccount() {
      const name = ($('#modal-reg-name')?.value || '').trim();
      const pin = ($('#modal-reg-pin')?.value || '').trim() || '0000';
      const salary = parseAmount($('#modal-reg-salary')?.value);
      const joinGen = !!$('#modal-reg-join-general')?.checked;

      if (!name) {
        alert("Escribe tu nombre para crear la cuenta.");
        return;
      }
      if (!supabaseClient) return;

      // Check if name already exists
      const existing = sbGlobalUsers.find(u => u.nombre.toLowerCase() === name.toLowerCase());
      if (existing) {
        alert(`El usuario «${existing.nombre}» ya existe. Selecciona la pestaña «Entrar con mi usuario».`);
        switchAuthModalTab('login');
        return;
      }

      closeUniversalModal();
      const hashedNewPin = await hashSecretPBKDF2(pin);
      const { data: created, error } = await supabaseClient
        .from('usuarios')
        .insert([{ nombre: name, deuda: 0, password: hashedNewPin }])
        .select();

      if (error || !created || created.length === 0) {
        alert("Error creando usuario en Supabase: " + (error?.message || "Desconocido"));
        return;
      }

      const newUser = created[0];
      const genGroupId = window.generalGroupId || 1;
      if (joinGen && genGroupId) {
        await supabaseClient.from('grupo_usuarios').insert([{
          grupo_id: genGroupId,
          usuario_id: newUser.id,
          deuda: 0
        }]);
      }

      // Initialize personal profile for this new user
      loggedUserId = Number(newUser.id);
      isAdmin = name.toLowerCase() === 'hugo';
      localStorage.setItem('logged_user_id', String(loggedUserId));
      localStorage.setItem('is_admin', isAdmin ? 'true' : 'false');

      S = blankState(salary);
      saveLocalState(true);
      showToast(`¡Cuenta de ${name} creada en Supabase! 🎉`);
      await cargarDatosSupabase(false);
    }

    async function updateMySupabasePin() {
      const newPin = ($('#modal-new-pin')?.value || '').trim();
      if (!newPin || !loggedUserId || !supabaseClient) return;
      const hashedPin = await hashSecretPBKDF2(newPin);
      await supabaseClient.from('usuarios').update({ password: hashedPin }).eq('id', loggedUserId);
      closeUniversalModal();
      showToast("PIN actualizado de forma segura en Supabase ✓");
      await cargarDatosSupabase();
    }

    async function editSupabaseUserAdmin(userId) {
      if (!isAdmin || !supabaseClient) return;
      const u = sbGlobalUsers.find(x => Number(x.id) === Number(userId));
      if (!u) return;
      const newName = prompt(`Nombre del usuario #${u.id}:`, u.nombre);
      if (newName === null) return;
      const newPin = prompt(`Nuevo PIN para ${newName} (déjalo vacío para mantener el actual):`, '');
      if (newPin === null) return;
      const patch = { nombre: newName.trim() };
      if (newPin.trim()) {
        patch.password = await hashSecretPBKDF2(newPin.trim());
      }
      await supabaseClient.from('usuarios').update(patch).eq('id', u.id);
      showToast("Usuario actualizado ✓");
      await cargarDatosSupabase();
    }

    function copySupabaseMigrationSQL() {
      const sql = `-- Nuevas columnas para registro personal por usuario en Supabase
ALTER TABLE public.usuarios
  ADD COLUMN IF NOT EXISTS datos_personales JSONB DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS telefono_bizum TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS avatar_color TEXT DEFAULT '#4f46e5',
  ADD COLUMN IF NOT EXISTS presupuesto_mensual NUMERIC(12,2) DEFAULT 0,
  ADD COLUMN IF NOT EXISTS nomina_mensual NUMERIC(12,2) DEFAULT 0;

ALTER TABLE public.movimientos
  ADD COLUMN IF NOT EXISTS acreedor_id BIGINT REFERENCES public.usuarios(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS fecha_vencimiento DATE;`;
      navigator.clipboard?.writeText(sql);
      showToast("SQL copiado al portapapeles ✓");
    }

    async function seedDemoForCurrentUser() {
      await dbClearAllPersonalMonthlyData(loggedUserId);
      seedInitialData();
      saveLocalState(false);
      renderAllViews();
      await syncUserPersonalDataToCloud();
      renderAllViews();
      showToast("Datos de ejemplo guardados en Base de Datos ✓");
    }

    // Group Creation & Deletion
    function openNewGroupModal() {
      openUniversalModal(`
        <div class="flex flex-col gap-4">
          <div class="flex items-center justify-between pb-2 border-b border-outline-variant/25">
            <h3 class="font-headline-sm text-base font-extrabold text-on-surface">Crear Nuevo Grupo en Supabase Cloud</h3>
            <button onclick="closeUniversalModal()" class="p-1 rounded-full text-on-surface-variant hover:bg-surface-container">${ico('close', 'text-[19px]')}</button>
          </div>
          <div>
            <label class="text-xs font-bold text-on-surface-variant block mb-1">Nombre del grupo</label>
            <input id="new-cloud-group-name" type="text" placeholder="Ej. Viaje Mallorca, Piso, Cena Navidad..." class="w-full px-3.5 py-2.5 rounded-xl bg-surface-container-low border border-outline-variant/40 text-sm font-bold text-on-surface"/>
          </div>
          <button onclick="createSupabaseGroup()" class="w-full py-3 rounded-xl bg-primary text-on-primary font-label-lg text-sm font-bold hover:bg-primary-container transition active-scale">
            Crear Grupo
          </button>
        </div>
      `);
    }

    async function createSupabaseGroup() {
      const name = ($('#new-cloud-group-name')?.value || '').trim();
      if (!name || !supabaseClient) return;
      closeUniversalModal();
      const { data } = await supabaseClient.from('grupos').insert([{ nombre: name, admin_id: loggedUserId || 2 }]).select();
      if (data && data.length > 0) {
        currentGroupId = data[0].id;
        localStorage.setItem('last_group_id', currentGroupId);
        // Automatically add the creator as a member of their new group
        if (loggedUserId) {
          await supabaseClient.from('grupo_usuarios').insert([{ grupo_id: currentGroupId, usuario_id: loggedUserId, deuda: 0 }]);
        }
      }
      showToast(`Grupo «${name}» creado ✓`);
      await cargarDatosSupabase();
    }

    async function deleteCurrentCloudGroup() {
      if (!currentGroupId || !supabaseClient) return;
      const g = sbGrupos.find(x => String(x.id) === String(currentGroupId));
      if (!g) return;
      if ((Number(g.id) === 1 || Number(g.id) === Number(window.generalGroupId)) && !isAdmin) {
        alert("El grupo General solo puede ser eliminado por Hugo (Super Admin).");
        return;
      }
      if (!confirm(`¿Seguro que quieres eliminar el grupo «${g.nombre}» y todos sus movimientos en Supabase?`)) return;
      await supabaseClient.from('movimientos').delete().eq('grupo_id', currentGroupId);
      await supabaseClient.from('grupo_usuarios').delete().eq('grupo_id', currentGroupId);
      await supabaseClient.from('grupos').delete().eq('id', currentGroupId);
      currentGroupId = null;
      localStorage.removeItem('last_group_id');
      showToast("Grupo eliminado ✓");
      await cargarDatosSupabase();
    }

    // Add Member to Supabase Group
    function openAddCloudMemberModal() {
      const existingNames = sbGlobalUsers.map(u => `<option value="${esc(u.nombre)}"></option>`).join('');
      openUniversalModal(`
        <div class="flex flex-col gap-4">
          <div class="flex items-center justify-between pb-2 border-b border-outline-variant/25">
            <h3 class="font-headline-sm text-base font-extrabold text-on-surface">Añadir Miembro al Grupo Cloud</h3>
            <button onclick="closeUniversalModal()" class="p-1 rounded-full text-on-surface-variant hover:bg-surface-container">${ico('close', 'text-[19px]')}</button>
          </div>
          <div>
            <label class="text-xs font-bold text-on-surface-variant block mb-1">Nombre del amigo (elige existente o crea nuevo)</label>
            <input id="cloud-member-name" list="global-users-datalist" type="text" placeholder="Ej. Ivan, Ximo, Cosials, Lucia..." class="w-full px-3.5 py-2.5 rounded-xl bg-surface-container-low border border-outline-variant/40 text-sm font-bold text-on-surface"/>
            <datalist id="global-users-datalist">${existingNames}</datalist>
          </div>
          <div>
            <label class="text-xs font-bold text-on-surface-variant block mb-1">PIN (si es un usuario nuevo)</label>
            <input id="cloud-member-pin" type="password" placeholder="Por defecto: 0000" class="w-full px-3.5 py-2.5 rounded-xl bg-surface-container-low border border-outline-variant/40 text-sm text-on-surface"/>
          </div>
          <button onclick="createSupabaseGroupMember()" class="w-full py-3 rounded-xl bg-primary text-on-primary font-label-lg text-sm font-bold hover:bg-primary-container transition active-scale">
            Vincular al Grupo
          </button>
        </div>
      `);
    }

    async function createSupabaseGroupMember() {
      const name = ($('#cloud-member-name')?.value || '').trim();
      const pin = ($('#cloud-member-pin')?.value || '').trim() || '0000';
      if (!name || !supabaseClient || !currentGroupId) return;
      closeUniversalModal();

      let userId = null;
      const existing = sbGlobalUsers.find(u => u.nombre.toLowerCase() === name.toLowerCase());
      if (existing) {
        userId = existing.id;
      } else {
        const { data: newUser } = await supabaseClient.from('usuarios').insert([{ nombre: name, deuda: 0, password: pin }]).select();
        if (newUser && newUser.length > 0) userId = newUser[0].id;
      }

      if (userId) {
        const already = sbAllGroupRelations.some(r => String(r.grupo_id) === String(currentGroupId) && Number(r.usuario_id) === Number(userId));
        if (!already) {
          await supabaseClient.from('grupo_usuarios').insert([{ grupo_id: currentGroupId, usuario_id: userId, deuda: 0 }]);
        }
      }
      showToast(`${name} añadido al grupo ✓`);
      await cargarDatosSupabase();
    }

    // Global / Selective / Exact-Per-Person Group Charge Split Modal
    let globalSplitMode = "equal"; // 'equal' | 'exact'

    function openGlobalChargeModal(mode = "equal") {
      if (!loggedUserId) {
        showToast("🔒 Vista de solo consulta. Inicia sesión para repartir cargos en grupos.");
        return;
      }
      globalSplitMode = mode;
      const currGroup = sbGrupos.find(g => String(g.id) === String(currentGroupId));
      const gName = currGroup ? currGroup.nombre : "Grupo";

      const membersRowsHtml = sbUsuariosGrupo.map(u => {
        if (globalSplitMode === "exact") {
          return `
            <div class="flex items-center justify-between p-2.5 rounded-xl bg-surface-container-low border border-outline-variant/30 gap-2">
              <div class="min-w-0">
                <p class="text-xs font-extrabold text-on-surface truncate">${esc(u.nombre)}</p>
                <p class="text-[10px] text-on-surface-variant">Deuda actual: ${fmt(u.deuda)}</p>
              </div>
              <div class="relative w-28 flex-shrink-0">
                <input type="number" step="0.01" data-exact-member="${u.id}" placeholder="0.00" oninput="recalcGlobalModalSplit()" class="w-full pr-6 pl-2.5 py-1.5 rounded-lg bg-surface-container-lowest border border-outline-variant/40 text-right text-xs font-extrabold text-on-surface"/>
                <span class="absolute right-2 top-1/2 -translate-y-1/2 text-[11px] font-bold text-outline">€</span>
              </div>
            </div>`;
        }
        return `
          <label class="flex items-center justify-between p-2.5 rounded-xl bg-surface-container-low border border-outline-variant/30 cursor-pointer">
            <div class="flex items-center gap-2.5">
              <input type="checkbox" data-split-member="${u.id}" checked onchange="recalcGlobalModalSplit()" class="w-4 h-4 rounded text-primary focus:ring-primary"/>
              <span class="text-xs font-bold text-on-surface">${esc(u.nombre)}</span>
            </div>
            <span class="text-[11px] text-on-surface-variant tabular-nums">Deuda: ${fmt(u.deuda)}</span>
          </label>`;
      }).join('');

      openUniversalModal(`
        <div class="flex flex-col gap-3.5">
          <div class="flex items-center justify-between pb-2 border-b border-outline-variant/25">
            <div>
              <h3 class="font-headline-sm text-base font-extrabold text-on-surface">Repartir Gasto en ${esc(gName)}</h3>
              <p class="text-xs text-on-surface-variant">Partes iguales o importe personalizado por amigo</p>
            </div>
            <button onclick="closeUniversalModal()" class="p-1 rounded-full text-on-surface-variant hover:bg-surface-container">${ico('close', 'text-[19px]')}</button>
          </div>

          <!-- Mode Switcher: Equal vs Exact -->
          <div class="grid grid-cols-2 bg-surface-container p-1 rounded-xl gap-1">
            <button type="button" onclick="openGlobalChargeModal('equal')" class="py-2 rounded-lg text-xs font-extrabold transition ${globalSplitMode === 'equal' ? 'bg-surface-container-lowest text-primary shadow-xs' : 'text-on-surface-variant'}">
              ⚖️ A partes iguales
            </button>
            <button type="button" onclick="openGlobalChargeModal('exact')" class="py-2 rounded-lg text-xs font-extrabold transition ${globalSplitMode === 'exact' ? 'bg-surface-container-lowest text-primary shadow-xs' : 'text-on-surface-variant'}">
              🎯 Importes exactos
            </button>
          </div>

          <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
            ${globalSplitMode === 'equal' ? `
              <div>
                <label class="text-xs font-bold text-on-surface-variant block mb-1">Importe TOTAL a dividir (€)</label>
                <input id="global-split-amount" type="number" step="0.01" placeholder="21.00" oninput="recalcGlobalModalSplit()" class="w-full px-3.5 py-2.5 rounded-xl bg-surface-container-low border border-outline-variant/40 text-lg font-extrabold text-on-surface"/>
              </div>
            ` : `
              <div class="p-3 rounded-xl bg-primary/10 flex flex-col justify-center">
                <span class="text-[10px] font-extrabold uppercase text-primary">Suma total del reparto</span>
                <span id="global-exact-sum" class="font-headline-sm text-lg font-extrabold text-primary tabular-nums">0,00 €</span>
              </div>
            `}
            <div>
              <label class="text-xs font-bold text-on-surface-variant block mb-1">Categoría</label>
              <select id="global-split-cat" class="w-full px-3.5 py-2.5 rounded-xl bg-surface-container-low border border-outline-variant/40 text-sm font-bold text-on-surface">
                <option value="Suscripción">🎵 Suscripción (Spotify...)</option>
                <option value="Individual">🍔 Comida / Cena / Viaje</option>
                <option value="Fantasy">⚽ Castigo Fantasy</option>
                <option value="Varios">✨ Varios</option>
                <option value="General">📦 General</option>
              </select>
            </div>
          </div>

          <div>
            <label class="text-xs font-bold text-on-surface-variant block mb-1">Concepto / Motivo</label>
            <input id="global-split-concept" type="text" placeholder="Ej. Spotify Mensual, Cena Viernes, Jornada Fantasy..." class="w-full px-3.5 py-2.5 rounded-xl bg-surface-container-low border border-outline-variant/40 text-sm font-bold text-on-surface"/>
          </div>

          <div>
            <div class="flex items-center justify-between mb-1.5">
              <label class="text-xs font-bold text-on-surface-variant">${globalSplitMode === 'equal' ? 'Marca quiénes participan' : 'Escribe cuánto paga cada uno'}</label>
              <span id="global-split-preview" class="text-xs font-extrabold text-primary">0,00 € por persona</span>
            </div>
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-52 overflow-y-auto pr-1">
              ${membersRowsHtml}
            </div>
          </div>

          <button onclick="submitGlobalCloudCharge()" class="w-full py-3 rounded-xl bg-primary text-on-primary font-label-lg text-sm font-bold hover:bg-primary-container transition active-scale">
            Aplicar Cargos en Supabase
          </button>
        </div>
      `);
      recalcGlobalModalSplit();
    }

    function recalcGlobalModalSplit() {
      const preview = $('#global-split-preview');
      if (globalSplitMode === 'exact') {
        const inputs = [...$$('[data-exact-member]')];
        let sum = 0;
        let activeCount = 0;
        inputs.forEach(inp => {
          const val = parseAmount(inp.value);
          if (val > 0) {
            sum += val;
            activeCount++;
          }
        });
        const sumEl = $('#global-exact-sum');
        if (sumEl) sumEl.textContent = fmt(sum);
        if (preview) preview.textContent = `${activeCount} miembro(s) con cargo • Total ${fmt(sum)}`;
        return;
      }

      const total = parseAmount($('#global-split-amount')?.value);
      const checked = $$('[data-split-member]:checked');
      const count = checked.length;
      if (preview) {
        preview.textContent = count > 0 ? `${count} seleccionados → ${fmt(total / count)} c/u` : 'Selecciona al menos 1 miembro';
      }
    }

    async function submitGlobalCloudCharge() {
      if (!loggedUserId) {
        showToast("🔒 Vista de solo consulta. Inicia sesión para añadir cargos.");
        return;
      }
      if (!supabaseClient) return;
      const concept = ($('#global-split-concept')?.value || '').trim() || 'Cargo Compartido';
      const categoria = $('#global-split-cat')?.value || 'General';
      const nuevosMovs = [];

      if (globalSplitMode === 'exact') {
        const inputs = [...$$('[data-exact-member]')];
        const items = inputs.map(inp => {
          const cents = Money.toCents(parseAmount(inp.value));
          return { uidNum: Number(inp.dataset.exactMember), cents, amt: Money.fromCents(cents) };
        }).filter(x => x.cents > 0);

        if (items.length === 0) return;
        closeUniversalModal();

        for (const it of items) {
          const u = sbUsuariosGrupo.find(x => Number(x.id) === it.uidNum);
          if (!u) continue;
          const nuevaDeuda = Money.fromCents(Money.toCents(u.deuda || 0) + it.cents);
          if (u.relacion_id) {
            await supabaseClient.from('grupo_usuarios').update({ deuda: nuevaDeuda }).eq('id', u.relacion_id);
          } else {
            await supabaseClient.from('usuarios').update({ deuda: nuevaDeuda }).eq('id', u.id);
          }
          nuevosMovs.push({
            usuario_id: u.id,
            tipo: 'cargo',
            monto: it.amt,
            concepto: concept,
            estado: 'completado',
            categoria: categoria,
            grupo_id: currentGroupId
          });
        }
        await supabaseClient.from('movimientos').insert(nuevosMovs);
        showToast(`Cargos exactos aplicados a ${items.length} miembro(s) ✓`);
        await cargarDatosSupabase();
        return;
      }

      const totalCents = Money.toCents(parseAmount($('#global-split-amount')?.value));
      const checkedIds = [...$$('[data-split-member]:checked')].map(el => Number(el.dataset.splitMember));
      if (!(totalCents > 0) || checkedIds.length === 0) return;
      closeUniversalModal();

      const sharesCents = Money.splitEqual(totalCents, checkedIds.length);
      for (let i = 0; i < checkedIds.length; i++) {
        const uidNum = checkedIds[i];
        const u = sbUsuariosGrupo.find(x => Number(x.id) === uidNum);
        if (!u) continue;
        const shareCents = sharesCents[i];
        const nuevaDeuda = Money.fromCents(Money.toCents(u.deuda || 0) + shareCents);
        if (u.relacion_id) {
          await supabaseClient.from('grupo_usuarios').update({ deuda: nuevaDeuda }).eq('id', u.relacion_id);
        } else {
          await supabaseClient.from('usuarios').update({ deuda: nuevaDeuda }).eq('id', u.id);
        }
        nuevosMovs.push({
          usuario_id: u.id,
          tipo: 'cargo',
          monto: Money.fromCents(shareCents),
          concepto: concept,
          estado: 'completado',
          categoria: categoria,
          grupo_id: currentGroupId
        });
      }

      await supabaseClient.from('movimientos').insert(nuevosMovs);
      showToast(`Cargo repartido (${fmt(Money.fromCents(sharesCents[0]))} c/u) ✓`);
      await cargarDatosSupabase();
    }

    // Individual Charge in Supabase Group
    function openIndivChargeModal(userId, userName) {
      if (!loggedUserId) {
        showToast("🔒 Vista de solo consulta. Inicia sesión para añadir cargos.");
        return;
      }
      openUniversalModal(`
        <div class="flex flex-col gap-4">
          <div class="flex items-center justify-between pb-2 border-b border-outline-variant/25">
            <h3 class="font-headline-sm text-base font-extrabold text-on-surface">Añadir Cargo a ${esc(userName)}</h3>
            <button onclick="closeUniversalModal()" class="p-1 rounded-full text-on-surface-variant hover:bg-surface-container">${ico('close', 'text-[19px]')}</button>
          </div>
          <div>
            <label class="text-xs font-bold text-on-surface-variant block mb-1">Importe a sumar (€)</label>
            <input id="indiv-cloud-amount" type="number" step="0.01" placeholder="5.00" class="w-full px-3.5 py-2.5 rounded-xl bg-surface-container-low border border-outline-variant/40 text-2xl font-extrabold text-on-surface text-center"/>
          </div>
          <div>
            <label class="text-xs font-bold text-on-surface-variant block mb-1">Concepto</label>
            <input id="indiv-cloud-concept" type="text" placeholder="Ej. Castigo Fantasy, Cena, Bizum..." class="w-full px-3.5 py-2.5 rounded-xl bg-surface-container-low border border-outline-variant/40 text-sm font-bold text-on-surface"/>
          </div>
          <div>
            <label class="text-xs font-bold text-on-surface-variant block mb-1">Categoría</label>
            <select id="indiv-cloud-cat" class="w-full px-3.5 py-2.5 rounded-xl bg-surface-container-low border border-outline-variant/40 text-sm font-bold text-on-surface">
              <option value="Individual">🍔 Individual (Cena, Viaje...)</option>
              <option value="Fantasy">⚽ Fantasy</option>
              <option value="Suscripción">🎵 Suscripción</option>
              <option value="Varios">✨ Varios</option>
              <option value="General">📦 General</option>
            </select>
          </div>
          <button onclick="submitIndivCloudCharge(${userId})" class="w-full py-3 rounded-xl bg-primary text-on-primary font-label-lg text-sm font-bold hover:bg-primary-container transition active-scale">
            Guardar Cargo
          </button>
        </div>
      `);
    }

    async function submitIndivCloudCharge(userId) {
      if (!loggedUserId) {
        showToast("🔒 Vista de solo consulta. Inicia sesión para añadir cargos.");
        return;
      }
      const amountCents = Money.toCents(parseAmount($('#indiv-cloud-amount')?.value));
      const amount = Money.fromCents(amountCents);
      const concept = ($('#indiv-cloud-concept')?.value || '').trim() || 'Cargo Individual';
      const categoria = $('#indiv-cloud-cat')?.value || 'Individual';
      if (!(amountCents > 0) || !supabaseClient) return;
      closeUniversalModal();

      const u = sbUsuariosGrupo.find(x => Number(x.id) === Number(userId));
      if (!u) return;
      const nuevaDeuda = Money.fromCents(Money.toCents(u.deuda || 0) + amountCents);
      if (u.relacion_id) {
        await supabaseClient.from('grupo_usuarios').update({ deuda: nuevaDeuda }).eq('id', u.relacion_id);
      } else {
        await supabaseClient.from('usuarios').update({ deuda: nuevaDeuda }).eq('id', u.id);
      }
      await supabaseClient.from('movimientos').insert([{
        usuario_id: u.id,
        tipo: 'cargo',
        monto: amount,
        concepto: concept,
        estado: 'completado',
        categoria: categoria,
        grupo_id: currentGroupId
      }]);
      showToast(`Cargo de ${fmt(amount)} añadido a ${u.nombre} ✓`);
      await cargarDatosSupabase();
    }

    // Cloud Payment Modal (with optional reflection in Control Mensual)
    function openCloudPaymentModal(userId, userName, currentDeuda) {
      if (!loggedUserId) {
        showToast("🔒 Vista de solo consulta. Inicia sesión para marcar o registrar pagos.");
        return;
      }
      const currGroup = sbGrupos.find(g => String(g.id) === String(currentGroupId));
      const gName = currGroup ? currGroup.nombre : "Grupo";
      const canApproveDirectly = isAdmin || (currGroup && Number(currGroup.admin_id) === Number(loggedUserId));
      const isMyOwnDebt = Number(userId) === Number(loggedUserId);

      openUniversalModal(`
        <div class="flex flex-col gap-4">
          <div class="flex items-center justify-between pb-2 border-b border-outline-variant/25">
            <h3 class="font-headline-sm text-base font-extrabold text-on-surface">${canApproveDirectly && !isMyOwnDebt ? `Confirmar Cobro de ${esc(userName)}` : `Notificar mi Pago (${esc(userName)})`}</h3>
            <button onclick="closeUniversalModal()" class="p-1 rounded-full text-on-surface-variant hover:bg-surface-container">${ico('close', 'text-[19px]')}</button>
          </div>
          ${!canApproveDirectly ? `
            <div class="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-on-surface">
              Tu pago quedará en estado <strong>Pendiente</strong> hasta que el administrador del grupo confirme que ha recibido el Bizum/efectivo.
            </div>
          ` : ''}
          <div>
            <div class="flex justify-between items-center mb-1">
              <label class="text-xs font-bold text-on-surface-variant">Importe pagado (€)</label>
              <button onclick="$('#cloud-pay-amount').value='${Number(currentDeuda || 0).toFixed(2)}'" class="text-xs font-bold text-primary hover:underline">Saldar total (${fmt(currentDeuda)})</button>
            </div>
            <input id="cloud-pay-amount" type="number" step="0.01" value="${Number(currentDeuda || 0).toFixed(2)}" class="w-full px-3.5 py-2.5 rounded-xl bg-surface-container-low border border-outline-variant/40 text-2xl font-extrabold text-secondary text-center"/>
          </div>
          ${loggedUserId ? `
            <div class="p-3 rounded-xl bg-surface-container-low border border-outline-variant/30 flex flex-col gap-2">
              <label class="flex items-center gap-2 text-xs font-bold text-on-surface cursor-pointer">
                <input id="cloud-pay-reflect-mensual" type="checkbox" class="w-4 h-4 rounded text-primary"/>
                <span>${isMyOwnDebt ? `Apuntar también como Gasto (−) en mi Bolsillo` : `Reflejar cobro en mi Bolsillo`}</span>
              </label>
              ${!isMyOwnDebt ? `
                <select id="cloud-pay-offset-cat" class="w-full px-3 py-1.5 rounded-lg bg-surface-container-lowest border border-outline-variant/40 text-xs font-bold text-on-surface">
                  <option value="__income__">Como ingreso Bizum (+)</option>
                  ${allCats().map(c => `<option value="${esc(c.id)}">Compensar gasto en ${esc(c.name)} (neto real)</option>`).join('')}
                </select>
              ` : ''}
            </div>
          ` : ''}
          <button data-act="submit-cloud-pay" data-user-id="${userId}" data-user-name="${esc(userName)}" data-group-name="${esc(gName)}" class="w-full py-3 rounded-xl bg-secondary text-on-secondary font-label-lg text-sm font-bold hover:opacity-95 transition active-scale">
            ${canApproveDirectly ? 'Confirmar Pago Recibido' : 'Avisar de mi Pago'}
          </button>
        </div>
      `);
    }

    async function submitCloudPayment(userId, userName = "Miembro", gName = "Grupo") {
      if (!loggedUserId) {
        showToast("🔒 Vista de solo consulta. Inicia sesión para marcar o registrar pagos.");
        return;
      }
      const amount = parseAmount($('#cloud-pay-amount')?.value);
      const reflectInMensual = !!$('#cloud-pay-reflect-mensual')?.checked;
      const offsetCat = $('#cloud-pay-offset-cat')?.value || '__income__';
      if (!(amount > 0) || !supabaseClient) return;
      closeUniversalModal();

      const currGroup = sbGrupos.find(g => String(g.id) === String(currentGroupId));
      const canApproveDirectly = isAdmin || (currGroup && Number(currGroup.admin_id) === Number(loggedUserId));
      const estado = canApproveDirectly ? 'completado' : 'pendiente';
      const isMyOwnDebt = Number(userId) === Number(loggedUserId);

      await supabaseClient.from('movimientos').insert([{
        usuario_id: userId,
        tipo: 'pago',
        monto: amount,
        concepto: 'Pago',
        estado: estado,
        grupo_id: currentGroupId
      }]);

      if (canApproveDirectly) {
        const rel = sbAllGroupRelations.find(r => String(r.grupo_id) === String(currentGroupId) && Number(r.usuario_id) === Number(userId));
        if (rel) {
          const nuevaDeudaCents = Math.max(0, Money.toCents(rel.deuda || 0) - Money.toCents(amount));
          const nuevaDeuda = Money.fromCents(nuevaDeudaCents);
          await supabaseClient.from('grupo_usuarios').update({ deuda: nuevaDeuda }).eq('id', rel.id);
          if (nuevaDeudaCents === 0 && typeof confetti === 'function') {
            confetti({ particleCount: 130, spread: 70, origin: { y: 0.6 } });
          }
        }
      }

      if (reflectInMensual && S) {
        if (isMyOwnDebt) {
          const newExp = {
            id: uid(),
            amount: Math.round(amount * 100) / 100,
            cat: 'otros',
            method: 'bizum',
            note: `Pago grupo ${gName} #deuda`,
            date: todayStr(),
            tripId: '',
            refund: false,
            ts: Date.now()
          };
          S.expenses.push(newExp);
          await dbUpsertPersonalExpense(newExp);
        } else if (offsetCat && offsetCat !== '__income__') {
          await recordP2PCategoryCompensation(Money.toCents(amount), offsetCat, userName, `Compensación ${gName}`);
        } else {
          const newInc = {
            id: uid(),
            amount: Math.round(amount * 100) / 100,
            cat: 'bizum',
            source: `Cobro de ${userName} (${gName})`,
            note: 'Deuda grupo saldada',
            date: todayStr()
          };
          S.incomes.push(newInc);
          await dbUpsertPersonalIncome(newInc);
        }
      }

      showToast(canApproveDirectly ? "Pago confirmado ✓" : "Pago enviado a revisión ✓");
      await cargarDatosSupabase();
    }

    async function aprobarPagoSupabase(movId, userId, monto) {
      if (!loggedUserId || !supabaseClient) return;
      await supabaseClient.from('movimientos').update({ estado: 'completado' }).eq('id', movId);
      const u = sbUsuariosGrupo.find(x => Number(x.id) === Number(userId));
      if (u) {
        const nuevaDeudaCents = Math.max(0, Money.toCents(u.deuda || 0) - Money.toCents(monto));
        const nuevaDeuda = Money.fromCents(nuevaDeudaCents);
        if (u.relacion_id) {
          await supabaseClient.from('grupo_usuarios').update({ deuda: nuevaDeuda }).eq('id', u.relacion_id);
        } else {
          await supabaseClient.from('usuarios').update({ deuda: nuevaDeuda }).eq('id', userId);
        }
        if (nuevaDeudaCents === 0 && typeof confetti === 'function') {
          confetti({ particleCount: 120, spread: 70, origin: { y: 0.6 } });
        }
      }
      showToast("Pago aprobado ✓");
      await cargarDatosSupabase();
      renderNotificationsDrawerContent();
    }

    async function rechazarPagoSupabase(movId) {
      if (!loggedUserId || !supabaseClient || !confirm("¿Rechazar y eliminar esta notificación de pago?")) return;
      await supabaseClient.from('movimientos').delete().eq('id', movId);
      showToast("Notificación rechazada");
      await cargarDatosSupabase();
      renderNotificationsDrawerContent();
    }

    async function undoLastCloudAction(userId, userName) {
      if (!loggedUserId || !supabaseClient) return;
      const lastMov = sbMovimientos.find(m => Number(m.usuario_id) === Number(userId));
      if (!lastMov) {
        alert(`No hay movimientos en este grupo para ${userName}.`);
        return;
      }
      if (!confirm(`¿Deshacer el último movimiento de ${userName}?\n\nSe revertirá: ${lastMov.tipo.toUpperCase()} de ${fmt(lastMov.monto)} (${lastMov.concepto || 'Sin concepto'})`)) return;

      const u = sbUsuariosGrupo.find(x => Number(x.id) === Number(userId));
      if (u) {
        let nuevaDeudaCents = Money.toCents(u.deuda || 0);
        const movCents = Money.toCents(lastMov.monto || 0);
        if (lastMov.tipo === 'cargo') nuevaDeudaCents = Math.max(0, nuevaDeudaCents - movCents);
        else if (lastMov.tipo === 'pago') nuevaDeudaCents = nuevaDeudaCents + movCents;
        const nuevaDeuda = Money.fromCents(nuevaDeudaCents);

        if (u.relacion_id) {
          await supabaseClient.from('grupo_usuarios').update({ deuda: nuevaDeuda }).eq('id', u.relacion_id);
        } else {
          await supabaseClient.from('usuarios').update({ deuda: nuevaDeuda }).eq('id', u.id);
        }
      }
      await supabaseClient.from('movimientos').delete().eq('id', lastMov.id);
      showToast("Último movimiento revertido ✓");
      await cargarDatosSupabase();
    }

    async function resetAllCloudGroupDebts() {
      if (!loggedUserId || !supabaseClient) return;
      if (!confirm("⚠️ ¿Poner la deuda de TODOS los miembros de este grupo a 0,00 €?")) return;
      for (const u of sbUsuariosGrupo) {
        if (parseFloat(u.deuda) > 0) {
          await supabaseClient.from('movimientos').insert([{
            usuario_id: u.id,
            tipo: 'pago',
            monto: parseFloat(u.deuda),
            concepto: 'Liquidación Total (Admin)',
            estado: 'completado',
            grupo_id: currentGroupId
          }]);
          if (u.relacion_id) {
            await supabaseClient.from('grupo_usuarios').update({ deuda: 0 }).eq('id', u.relacion_id);
          } else {
            await supabaseClient.from('usuarios').update({ deuda: 0 }).eq('id', u.id);
          }
        }
      }
      await supabaseClient.from('movimientos').update({ estado: 'completado' }).eq('tipo', 'pago').eq('estado', 'pendiente').eq('grupo_id', currentGroupId);
      showToast("Todas las deudas liquidadas ✓");
      await cargarDatosSupabase();
    }

    async function hardResetCloudHistory() {
      if (!loggedUserId || !supabaseClient) return;
      const res = prompt('Escribe "BORRAR" para vaciar el historial de este grupo y poner sus deudas a 0€:');
      if (res !== 'BORRAR') return;
      await supabaseClient.from('movimientos').delete().eq('grupo_id', currentGroupId);
      for (const u of sbUsuariosGrupo) {
        if (u.relacion_id) await supabaseClient.from('grupo_usuarios').update({ deuda: 0 }).eq('id', u.relacion_id);
      }
      showToast("Historial del grupo reseteado ✓");
      await cargarDatosSupabase();
    }

    function openCloudUserDetailsModal(userId, userName) {
      if (!loggedUserId) {
        showToast("🔒 Inicia sesión para ver la posición en otros grupos");
        openProfileOrLogin();
        return;
      }
      const userRels = sbAllGroupRelations.filter(r => Number(r.usuario_id) === Number(userId));
      let totalGlobal = 0;
      const rowsHtml = userRels.map(rel => {
        const g = sbAllGrupos.find(x => Number(x.id) === Number(rel.grupo_id));
        const d = parseFloat(rel.deuda || 0);
        totalGlobal += d;
        return `
          <div class="p-3 rounded-xl bg-surface-container-low flex items-center justify-between">
            <div class="flex items-center gap-2">
              ${ico('groups', 'text-primary text-[18px]')}
              <span class="font-bold text-sm text-on-surface">${esc(g ? g.nombre : 'Grupo #' + rel.grupo_id)}</span>
            </div>
            <span class="font-extrabold text-sm tabular-nums ${d > 0 ? 'text-tertiary' : 'text-secondary'}">${fmt(d)}</span>
          </div>`;
      }).join('');

      openUniversalModal(`
        <div class="flex flex-col gap-4">
          <div class="flex items-center justify-between pb-2 border-b border-outline-variant/25">
            <h3 class="font-headline-sm text-base font-extrabold text-on-surface">Posición en Grupos: ${esc(userName)}</h3>
            <button onclick="closeUniversalModal()" class="p-1 rounded-full text-on-surface-variant hover:bg-surface-container">${ico('close', 'text-[19px]')}</button>
          </div>
          <div class="p-4 rounded-2xl bg-surface-container text-center">
            <span class="text-xs font-bold uppercase text-on-surface-variant">Deuda Total Acumulada en Todos los Grupos</span>
            <p class="font-display-currency-mobile text-3xl font-extrabold mt-1 tabular-nums ${totalGlobal > 0 ? 'text-tertiary' : 'text-secondary'}">${fmt(totalGlobal)}</p>
          </div>
          <div class="flex flex-col gap-2">
            ${rowsHtml || `<p class="text-xs text-center text-on-surface-variant">Sin grupos asignados.</p>`}
          </div>
          <div class="flex items-center justify-between pt-2">
            ${isAdmin ? `
              <button data-act="remove-group-member" data-user-id="${userId}" data-user-name="${esc(userName)}" class="text-xs font-bold text-tertiary hover:underline">
                Quitar del grupo actual
              </button>` : '<span></span>'}
            ${totalGlobal > 0 ? `
              <button data-act="whatsapp-claim" data-person="${esc(userName)}" data-amount="${totalGlobal}" data-note="Cuentas acumuladas" class="px-4 py-2 rounded-xl bg-secondary text-white text-xs font-bold">
                Reclamar total por WhatsApp
              </button>` : ''}
          </div>
        </div>
      `);
    }

    async function removeMemberFromCurrentGroup(userId, userName) {
      if (!isAdmin || !supabaseClient || !currentGroupId) return;
      if (!confirm(`¿Quitar a ${userName} del grupo actual?`)) return;
      await supabaseClient.from('grupo_usuarios').delete().eq('usuario_id', userId).eq('grupo_id', currentGroupId);
      showToast(`${userName} eliminado del grupo`);
      await cargarDatosSupabase();
    }

    function sendGroupWhatsAppReminder() {
      const deudores = sbUsuariosGrupo.filter(u => parseFloat(u.deuda) > 0);
      if (deudores.length === 0) {
        showToast("¡Nadie debe dinero en este grupo!");
        return;
      }
      haptic('light');
      const currGroup = sbGrupos.find(g => String(g.id) === String(currentGroupId));
      const gName = currGroup ? currGroup.nombre : "Cuentas Hugo";
      const totalDeuda = deudores.reduce((acc, u) => acc + parseFloat(u.deuda), 0);
      let msg = `👋 ¡Hola a todos! Resumen de *${gName}*:\n\nHay un total de *${fmt(totalDeuda)}* pendientes:\n`;
      deudores.forEach(u => {
        msg += `• *${u.nombre}*: ${fmt(u.deuda)}\n`;
      });
      msg += `\nPor favor, enviad Bizum y marcad «He pagado» en la app. ¡Gracias! 💸`;
      window.open(`https://api.whatsapp.com/send?text=${encodeURIComponent(msg)}`, '_blank');
    }

    function sendIndividualWhatsAppClaim(personName, amount, concept = "") {
      haptic('light');
      const motivo = concept ? ` por *${concept}*` : '';
      const msg = `¡Hola ${personName}! 👋 Te recuerdo que tienes pendiente *${fmt(amount)}*${motivo}. Cuando puedas mándame un Bizum y lo dejamos saldado. ¡Gracias! 💸`;
      window.open(`https://api.whatsapp.com/send?text=${encodeURIComponent(msg)}`, '_blank');
    }

    function shareTextNatively(title, text) {
      haptic('light');
      if (typeof window.claridadNativeShare === 'function' && window.claridadNativeShare(title, text, '')) {
        return;
      }
      if (navigator && typeof navigator.share === 'function') {
        navigator.share({ title, text }).catch(() => {});
        return;
      }
      navigator.clipboard?.writeText(text);
      showToast('Texto copiado al portapapeles ✓');
    }

    function openBizumClaimModal(personName, amount, concept = "Cuentas pendientes") {
      const cleanAmt = Number(amount || 0).toFixed(2).replace('.', ',');
      const bizumConcept = `${concept} (${personName})`.slice(0, 35);
      const fullText = `¡Hola ${personName}! 👋 Tienes pendiente ${fmt(amount)} por «${concept}». Concepto Bizum: ${bizumConcept}`;

      openUniversalModal(`
        <div class="flex flex-col gap-4">
          <div class="flex items-center justify-between pb-2 border-b border-outline-variant/25">
            <div class="flex items-center gap-2.5">
              <span class="w-10 h-10 rounded-xl bg-tertiary/10 text-tertiary flex items-center justify-center">
                ${ico('send_to_mobile', 'text-[20px]')}
              </span>
              <div>
                <h3 class="font-headline-sm text-base font-extrabold text-on-surface">Reclamar por Bizum a ${esc(personName)}</h3>
                <p class="text-xs text-on-surface-variant">Copia rápida de importe y concepto o envío por WhatsApp</p>
              </div>
            </div>
            <button onclick="closeUniversalModal()" class="p-1 rounded-full text-on-surface-variant hover:bg-surface-container">${ico('close', 'text-[19px]')}</button>
          </div>

          <div class="grid grid-cols-2 gap-2.5">
            <div class="p-3 rounded-2xl bg-surface-container-low border border-outline-variant/30 flex flex-col justify-between gap-2">
              <div>
                <span class="text-[10px] font-extrabold uppercase text-on-surface-variant">Importe exacto</span>
                <p class="font-headline-md text-xl font-extrabold text-secondary tabular-nums">${fmt(amount)}</p>
              </div>
              <button onclick="copySensitiveToClipboard('${cleanAmt}', 'Importe ${cleanAmt}')" class="py-1.5 px-2.5 rounded-xl bg-secondary/15 text-secondary text-xs font-extrabold hover:bg-secondary/25 transition">
                Copiar importe
              </button>
            </div>

            <div class="p-3 rounded-2xl bg-surface-container-low border border-outline-variant/30 flex flex-col justify-between gap-2">
              <div>
                <span class="text-[10px] font-extrabold uppercase text-on-surface-variant">Concepto Bizum</span>
                <p class="font-label-lg text-xs font-bold text-on-surface truncate">${esc(bizumConcept)}</p>
              </div>
              <button data-act="copy-sensitive" data-text="${esc(bizumConcept)}" data-label="Concepto Bizum" class="py-1.5 px-2.5 rounded-xl bg-primary/15 text-primary text-xs font-extrabold hover:bg-primary/25 transition">
                Copiar concepto
              </button>
            </div>
          </div>

          <button data-act="share-native" data-title="Recordatorio Bizum" data-text="${esc(fullText)}" class="w-full py-2.5 px-4 rounded-xl bg-surface-container text-on-surface font-label-md text-xs font-bold hover:bg-surface-container-high transition flex items-center justify-center gap-1.5 active-scale">
            ${ico('ios_share', 'text-[17px]')}
            Compartir / Copiar recordatorio
          </button>

          <div class="grid grid-cols-2 gap-2">
            <button data-act="send-reminder" data-close-modal="1" data-person="${esc(personName)}" data-cents="${Money.toCents(amount)}" data-tone="suave" class="py-2.5 px-3 rounded-xl bg-secondary text-on-secondary font-label-md text-xs font-extrabold hover:opacity-95 transition flex items-center justify-center gap-1.5 active-scale">
              🙂 WhatsApp suave
            </button>
            <button data-act="send-reminder" data-close-modal="1" data-person="${esc(personName)}" data-cents="${Money.toCents(amount)}" data-tone="humor" class="py-2.5 px-3 rounded-xl bg-amber-500 text-white font-label-md text-xs font-extrabold hover:opacity-95 transition flex items-center justify-center gap-1.5 active-scale">
              ☕ Con humor
            </button>
          </div>
          <div class="grid grid-cols-2 gap-2">
            <a href="https://paypal.me" target="_blank" rel="noopener" class="py-2 px-3 rounded-xl border border-outline-variant/45 text-center text-[11px] font-bold text-on-surface hover:bg-surface-container transition">Abrir PayPal.me</a>
            <a href="https://revolut.me" target="_blank" rel="noopener" class="py-2 px-3 rounded-xl border border-outline-variant/45 text-center text-[11px] font-bold text-on-surface hover:bg-surface-container transition">Abrir Revolut.me</a>
          </div>
        </div>
      `);
    }

    function openIOSDownloadModal() {
      const uidNum = loggedUserId || 2;
      const userName = currentLoggedUserName();
      const ipaDirectUrl = "https://hugosaezz.github.io/claridad-financiera/ClaridadFinanciera.ipa";
      const ipaReleaseUrl = "https://github.com/hugosaezz/claridad-financiera/releases/latest/download/ClaridadFinanciera.ipa";
      const nativeShortcutUrl = `claridad://pay?add=IMPORTE&desc=COMERCIO&user=${uidNum}`;
      const webShortcutUrl = `https://hugosaezz.github.io/claridad-financiera/?add=IMPORTE&desc=COMERCIO&user=${uidNum}`;

      openUniversalModal(`
        <div class="flex flex-col gap-4">
          <div class="flex items-center justify-between pb-2 border-b border-outline-variant/25">
            <div class="flex items-center gap-3">
              <img src="assets/logo.svg" alt="Logo" class="w-11 h-11 rounded-2xl shadow-sm"/>
              <div>
                <h3 class="font-headline-sm text-base font-extrabold text-on-surface">iPhone (.IPA) &amp; Atajo Apple Pay</h3>
                <p class="text-xs text-on-surface-variant">Claridad Financiera v2.0 • Cuenta de ${esc(userName)} (#${uidNum})</p>
              </div>
            </div>
            <button onclick="closeUniversalModal()" class="p-1 rounded-full text-on-surface-variant hover:bg-surface-container">${ico('close', 'text-[19px]')}</button>
          </div>

          <!-- 1. Native .IPA Download -->
          <div class="p-4 rounded-2xl bg-surface-container-low border border-outline-variant/30 flex flex-col gap-3">
            <div class="flex items-center justify-between">
              <span class="text-xs font-extrabold uppercase text-primary">1. Descargar Aplicación .IPA para iPhone</span>
              <span class="text-[10px] font-bold px-2 py-0.5 rounded-full bg-primary/10 text-primary">iOS 15.0+ ARM64</span>
            </div>
            <p class="text-xs text-on-surface-variant leading-relaxed">
              Instala el archivo <code>ClaridadFinanciera.ipa</code> en tu iPhone con <strong>AltStore</strong>, <strong>SideStore</strong>, <strong>Sideloadly</strong> o <strong>TrollStore</strong>. Incluye el esquema nativo <code>claridad://</code> para el atajo de Apple Pay.
            </p>
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <a href="ClaridadFinanciera.ipa" download="ClaridadFinanciera.ipa" class="py-2.5 px-3 rounded-xl bg-primary text-on-primary font-label-md text-xs font-bold flex items-center justify-center gap-1.5 shadow-sm hover:bg-primary-container transition active-scale">
                ${ico('download', 'text-[17px]')}
                Descargar .IPA directo
              </a>
              <a href="${ipaReleaseUrl}" target="_blank" rel="noopener" class="py-2.5 px-3 rounded-xl bg-surface-container text-on-surface font-label-md text-xs font-bold flex items-center justify-center gap-1.5 hover:bg-surface-container-high transition active-scale">
                ${ico('inventory_2', 'text-[17px]')}
                GitHub Release (.IPA)
              </a>
            </div>
            <div class="grid grid-cols-2 gap-2 pt-1">
              <a href="altstore://install?url=${encodeURIComponent(ipaDirectUrl)}" class="py-2 px-3 rounded-xl border border-outline-variant/50 text-on-surface font-label-md text-[11px] font-bold flex items-center justify-center gap-1 hover:bg-surface-container transition">
                ${ico('open_in_new', 'text-[14px] text-primary')}
                Abrir en AltStore
              </a>
              <a href="sidestore://install?url=${encodeURIComponent(ipaDirectUrl)}" class="py-2 px-3 rounded-xl border border-outline-variant/50 text-on-surface font-label-md text-[11px] font-bold flex items-center justify-center gap-1 hover:bg-surface-container transition">
                ${ico('open_in_new', 'text-[14px] text-secondary')}
                Abrir en SideStore
              </a>
            </div>
          </div>

          <!-- 2. Apple Pay iPhone Shortcut Setup (Works on both .IPA and Web) -->
          <div class="p-4 rounded-2xl bg-secondary/5 border border-secondary/25 flex flex-col gap-2.5">
            <div class="flex items-center justify-between">
              <span class="text-xs font-extrabold uppercase text-secondary flex items-center gap-1">
                ${ico('contactless', 'text-[16px]')}
                2. Atajo Automático de Apple Pay (App .IPA y Web)
              </span>
              <button onclick="simulateApplePayShortcutPayment()" class="text-[11px] font-extrabold px-2.5 py-1 rounded-lg bg-secondary text-on-secondary hover:opacity-90 transition">
                ⚡ Probar ahora
              </button>
            </div>
            <p class="text-xs text-on-surface-variant leading-relaxed">
              En tu iPhone abre la app <strong>Atajos → Automatización → + → Transacción (Al pagar con Apple Pay)</strong>, añade la acción <strong>«Abrir URLs»</strong> y pega cualquiera de estas dos URLs (sustituyendo <code>IMPORTE</code> y <code>COMERCIO</code> por las variables de la transacción):
            </p>

            <div class="flex flex-col gap-1.5">
              <div class="flex items-center justify-between gap-2 p-2 rounded-xl bg-surface-container-lowest border border-outline-variant/40">
                <div class="min-w-0">
                  <span class="text-[10px] font-extrabold text-primary uppercase block">Para abrir la App Nativa (.IPA)</span>
                  <code class="text-[11px] font-mono text-on-surface truncate block">${esc(nativeShortcutUrl)}</code>
                </div>
                <button onclick="navigator.clipboard?.writeText('${nativeShortcutUrl}'); showToast('URL de App .IPA copiada ✓')" class="px-2.5 py-1 rounded-lg bg-primary/10 text-primary text-[11px] font-bold flex-shrink-0">Copiar</button>
              </div>

              <div class="flex items-center justify-between gap-2 p-2 rounded-xl bg-surface-container-lowest border border-outline-variant/40">
                <div class="min-w-0">
                  <span class="text-[10px] font-extrabold text-secondary uppercase block">Para abrir la Web / PWA</span>
                  <code class="text-[11px] font-mono text-on-surface truncate block">${esc(webShortcutUrl)}</code>
                </div>
                <button onclick="navigator.clipboard?.writeText('${webShortcutUrl}'); showToast('URL Web copiada ✓')" class="px-2.5 py-1 rounded-lg bg-secondary/15 text-secondary text-[11px] font-bold flex-shrink-0">Copiar</button>
              </div>
            </div>
            <p class="text-[11px] text-on-surface-variant">
              Ambos métodos categorizan el comercio automáticamente y sincronizan el gasto en tu cuenta de <strong>Supabase Cloud (#${uidNum})</strong> para que aparezca tanto en la web como en la app <code>.ipa</code>.
            </p>
          </div>
        </div>
      `);
    }

    // ============================================================================
    // 15B. INVESTMENTS, SINKING FUNDS, PAYDAY RITUAL, P2P COMPENSATION,
    //      MINIMUM BIZUM SETTLEMENTS, WEEKLY CHECK-IN & MONTHLY WRAPPED (0 €)
    // ============================================================================
    function openInvestmentModal(invId = null) {
      const inv = invId ? (S.investments || []).find(x => x.id === invId) : null;
      const baseCur = S?.settings?.currency || 'EUR';
      openUniversalModal(`
        <div class="flex flex-col gap-3.5">
          <div class="flex items-center justify-between pb-2 border-b border-outline-variant/25">
            <h3 class="font-headline-sm text-base font-extrabold text-on-surface">${inv ? 'Editar activo' : 'Nuevo activo de inversión'}</h3>
            <button onclick="closeUniversalModal()" class="w-9 h-9 rounded-full text-on-surface-variant hover:bg-surface-container flex items-center justify-center">${ico('close', 'text-[18px]')}</button>
          </div>
          <input type="hidden" id="inv-edit-id" value="${inv ? esc(inv.id) : ''}"/>
          <div>
            <label class="text-[11px] font-bold text-on-surface-variant block mb-1">Nombre del activo / bolsa</label>
            <input id="inv-name" type="text" value="${inv ? esc(inv.name) : ''}" placeholder="Ej. MSCI World ETF, Cuenta Remunerada..." class="w-full px-3.5 py-2.5 rounded-xl bg-surface-container-low border border-outline-variant/50 text-sm font-bold text-on-surface"/>
          </div>
          <div class="grid grid-cols-2 gap-2.5">
            <div>
              <label class="text-[11px] font-bold text-on-surface-variant block mb-1">Tipo</label>
              <select id="inv-kind" class="w-full px-3 py-2.5 rounded-xl bg-surface-container-low border border-outline-variant/50 text-xs font-bold text-on-surface">
                ${INVESTMENT_KINDS.map(k => `<option value="${k.id}" ${(inv?.kind || 'etf') === k.id ? 'selected' : ''}>${esc(k.name)}</option>`).join('')}
              </select>
            </div>
            <div>
              <label class="text-[11px] font-bold text-on-surface-variant block mb-1">DCA mensual (${esc(baseCur)})</label>
              <input id="inv-dca" type="number" step="10" value="${inv?.dca_monthly_cents ? Money.fromCents(inv.dca_monthly_cents) : ''}" placeholder="Ej. 200" class="w-full px-3 py-2.5 rounded-xl bg-surface-container-low border border-outline-variant/50 text-sm font-extrabold text-on-surface tabular-nums"/>
            </div>
          </div>
          <div class="grid grid-cols-2 gap-2.5 items-center">
            <div>
              <label class="text-[11px] font-bold text-on-surface-variant block mb-1">Día DCA (1-28)</label>
              <input id="inv-dca-day" type="number" min="1" max="28" value="${inv?.dca_day || 5}" class="w-full px-3 py-2 rounded-xl bg-surface-container-low border border-outline-variant/50 text-sm font-bold text-on-surface tabular-nums"/>
            </div>
            <label class="flex items-center gap-2 text-xs font-bold text-on-surface mt-4 cursor-pointer">
              <input id="inv-dca-auto" type="checkbox" ${inv?.dca_auto ? 'checked' : ''} class="w-4 h-4 rounded text-primary"/>
              Incluir en Día de Nómina
            </label>
          </div>
          <button onclick="saveInvestmentAsset()" class="w-full py-3 rounded-2xl bg-secondary text-on-secondary font-extrabold text-sm active-scale">Guardar activo</button>
          ${inv ? `<button data-act="inv-archive" data-inv-id="${esc(inv.id)}" class="w-full py-2 rounded-xl bg-tertiary/10 text-tertiary text-xs font-bold">Archivar activo</button>` : ''}
        </div>
      `);
    }

    function saveInvestmentAsset() {
      const id = ($('#inv-edit-id')?.value || '').trim();
      const name = ($('#inv-name')?.value || '').trim();
      if (!name) { showToast('Escribe un nombre para el activo'); return; }
      const kind = $('#inv-kind')?.value || 'etf';
      const dcaCents = Math.max(0, Money.toCents(parseAmount($('#inv-dca')?.value)));
      const dcaDay = Math.max(1, Math.min(28, parseInt($('#inv-dca-day')?.value || '5', 10) || 5));
      const dcaAuto = !!$('#inv-dca-auto')?.checked;
      const kObj = investmentKindById(kind);
      if (!Array.isArray(S.investments)) S.investments = [];

      if (id) {
        const existing = S.investments.find(x => x.id === id);
        if (existing) {
          existing.name = name; existing.kind = kind; existing.dca_monthly_cents = dcaCents;
          existing.dca_day = dcaDay; existing.dca_auto = dcaAuto; existing.color = kObj.color;
        }
      } else {
        S.investments.push({
          id: 'inv_' + uid(), name, kind, account_id: '', currency: S?.settings?.currency || 'EUR',
          dca_monthly_cents: dcaCents, dca_day: dcaDay, dca_auto: dcaAuto,
          current_value_cents: null, last_valued_at: null, color: kObj.color, archived: false
        });
      }
      saveLocalState(true);
      closeUniversalModal();
      renderAllViews();
      showToast(`Activo «${name}» guardado ✓`);
    }

    function deleteInvestmentAsset(invId) {
      const inv = (S.investments || []).find(x => x.id === invId);
      if (!inv) return;
      inv.archived = true;
      saveLocalState(true);
      closeUniversalModal();
      renderAllViews();
      showToast('Activo archivado');
    }

    function openInvestmentDepositModal(invId, defaultKind = 'deposit') {
      const inv = (S.investments || []).find(x => x.id === invId);
      if (!inv) return;
      openUniversalModal(`
        <div class="flex flex-col gap-3.5">
          <div class="flex items-center justify-between pb-2 border-b border-outline-variant/25">
            <h3 class="font-headline-sm text-base font-extrabold text-on-surface">${esc(inv.name)}</h3>
            <button onclick="closeUniversalModal()" class="w-9 h-9 rounded-full text-on-surface-variant hover:bg-surface-container flex items-center justify-center">${ico('close', 'text-[18px]')}</button>
          </div>
          <input type="hidden" id="inv-tx-id" value="${esc(inv.id)}"/>
          <div class="grid grid-cols-2 gap-2">
            <select id="inv-tx-kind" class="px-3 py-2.5 rounded-xl bg-surface-container-low border border-outline-variant/50 text-xs font-bold text-on-surface">
              <option value="deposit" ${defaultKind === 'deposit' ? 'selected' : ''}>Aportar a inversión</option>
              <option value="withdraw" ${defaultKind === 'withdraw' ? 'selected' : ''}>Retirar a liquidez</option>
            </select>
            <input id="inv-tx-date" type="date" value="${todayStr()}" class="px-3 py-2.5 rounded-xl bg-surface-container-low border border-outline-variant/50 text-xs font-bold text-on-surface"/>
          </div>
          <input id="inv-tx-amount" type="number" inputmode="decimal" step="0.01" value="${inv.dca_monthly_cents ? Money.fromCents(inv.dca_monthly_cents) : ''}" placeholder="0,00" class="w-full px-4 py-3 rounded-2xl bg-surface-container-low border border-outline-variant/50 text-2xl font-extrabold text-center text-secondary tabular-nums"/>
          <input id="inv-tx-note" type="text" placeholder="Nota opcional (ej. Aportación mensual)" class="w-full px-3.5 py-2.5 rounded-xl bg-surface-container-low border border-outline-variant/50 text-sm text-on-surface"/>
          <p class="text-[11px] text-on-surface-variant">Se descuenta del Safe-to-Spend pero <strong>no cuenta como gasto</strong>.</p>
          <button onclick="submitInvestmentTransfer()" class="w-full py-3 rounded-2xl bg-secondary text-on-secondary font-extrabold text-sm active-scale">Confirmar movimiento</button>
        </div>
      `);
    }

    async function submitInvestmentTransfer() {
      const invId = $('#inv-tx-id')?.value || '';
      const kind = $('#inv-tx-kind')?.value === 'withdraw' ? 'withdraw' : 'deposit';
      const amountCents = Money.toCents(parseAmount($('#inv-tx-amount')?.value));
      const date = $('#inv-tx-date')?.value || todayStr();
      const note = ($('#inv-tx-note')?.value || '').trim() || (kind === 'withdraw' ? 'Retirada cartera' : 'Aportación cartera');
      if (!invId || !(amountCents > 0)) { showToast('Introduce un importe válido'); return; }
      const baseCur = S?.settings?.currency || 'EUR';
      const tx = {
        id: 'itx_' + uid(), db_id: null, investment_id: invId, from_account_id: 'acc_main',
        kind, amount_cents: amountCents, amount_base_cents: amountCents, currency: baseCur,
        date, note, autoDcaId: '', ts: Date.now()
      };
      if (!Array.isArray(S.investmentTransfers)) S.investmentTransfers = [];
      S.investmentTransfers.push(tx);
      closeUniversalModal();
      viewMk = monthKey(date);
      renderAllViews();
      await dbUpsertPersonalInvestment(tx);
      showToast(kind === 'withdraw' ? `Retirada registrada: +${fmt(Money.fromCents(amountCents))}` : `Aportación invertida: ${fmt(Money.fromCents(amountCents))} ✓`);
    }

    function openInvestmentValuateModal(invId) {
      const inv = (S.investments || []).find(x => x.id === invId);
      if (!inv) return;
      const curVal = inv.current_value_cents != null ? Money.fromCents(inv.current_value_cents) : '';
      openUniversalModal(`
        <div class="flex flex-col gap-3.5">
          <div class="flex items-center justify-between pb-2 border-b border-outline-variant/25">
            <h3 class="font-headline-sm text-base font-extrabold text-on-surface">Actualizar valor · ${esc(inv.name)}</h3>
            <button onclick="closeUniversalModal()" class="w-9 h-9 rounded-full text-on-surface-variant hover:bg-surface-container flex items-center justify-center">${ico('close', 'text-[18px]')}</button>
          </div>
          <input type="hidden" id="inv-val-id" value="${esc(inv.id)}"/>
          <p class="text-xs text-on-surface-variant">Introduce el saldo actual que muestra tu bróker o banco para calcular tu rentabilidad real (100 % offline, sin APIs).</p>
          <input id="inv-val-amount" type="number" inputmode="decimal" step="0.01" value="${curVal}" placeholder="Valor actual (€)" class="w-full px-4 py-3 rounded-2xl bg-surface-container-low border border-outline-variant/50 text-2xl font-extrabold text-center text-primary tabular-nums"/>
          <button onclick="saveInvestmentValuation()" class="w-full py-3 rounded-2xl bg-primary text-on-primary font-extrabold text-sm active-scale">Guardar valoración</button>
        </div>
      `);
    }

    function saveInvestmentValuation() {
      const invId = $('#inv-val-id')?.value || '';
      const inv = (S.investments || []).find(x => x.id === invId);
      if (!inv) return;
      const valCents = Math.max(0, Money.toCents(parseAmount($('#inv-val-amount')?.value)));
      inv.current_value_cents = valCents;
      inv.last_valued_at = todayStr();
      saveLocalState(true);
      closeUniversalModal();
      renderAllViews();
      showToast(`Valoración de ${inv.name} actualizada ✓`);
    }

    /** Sinking Funds (Fondos Previstos prorrateados antes del Safe-to-Spend) */
    function openSinkingFundModal() {
      openUniversalModal(`
        <div class="flex flex-col gap-3.5">
          <div class="flex items-center justify-between pb-2 border-b border-outline-variant/25">
            <h3 class="font-headline-sm text-base font-extrabold text-on-surface">Nuevo Fondo Previsto / Meta</h3>
            <button onclick="closeUniversalModal()" class="w-9 h-9 rounded-full text-on-surface-variant hover:bg-surface-container flex items-center justify-center">${ico('close', 'text-[18px]')}</button>
          </div>
          <div>
            <label class="text-[11px] font-bold text-on-surface-variant block mb-1">Concepto (ej. Seguro coche, Vacaciones, IBI)</label>
            <input id="sf-name" type="text" placeholder="Ej. Seguro del coche" class="w-full px-3.5 py-2.5 rounded-xl bg-surface-container-low border border-outline-variant/50 text-sm font-bold text-on-surface"/>
          </div>
          <div class="grid grid-cols-2 gap-2.5">
            <div>
              <label class="text-[11px] font-bold text-on-surface-variant block mb-1">Importe objetivo (€)</label>
              <input id="sf-target" type="number" step="10" placeholder="600" class="w-full px-3 py-2.5 rounded-xl bg-surface-container-low border border-outline-variant/50 text-sm font-extrabold text-on-surface tabular-nums"/>
            </div>
            <div>
              <label class="text-[11px] font-bold text-on-surface-variant block mb-1">Fecha prevista</label>
              <input id="sf-deadline" type="date" value="${todayStr()}" class="w-full px-3 py-2.5 rounded-xl bg-surface-container-low border border-outline-variant/50 text-xs font-bold text-on-surface"/>
            </div>
          </div>
          <p class="text-[11px] text-on-surface-variant">Prorratearemos automáticamente la cuota mensual y la reservaremos antes de tu Safe-to-Spend.</p>
          <button onclick="saveSinkingFund()" class="w-full py-3 rounded-2xl bg-primary text-on-primary font-extrabold text-sm active-scale">Crear fondo previsto</button>
        </div>
      `);
    }

    function saveSinkingFund() {
      const name = ($('#sf-name')?.value || '').trim();
      const targetCents = Money.toCents(parseAmount($('#sf-target')?.value));
      const deadline = $('#sf-deadline')?.value || '';
      if (!name || !(targetCents > 0)) { showToast('Indica nombre e importe objetivo'); return; }
      if (!Array.isArray(S.goals)) S.goals = [];
      S.goals.push({
        id: 'sf_' + uid(), kind: 'sinking', name, target: Money.fromCents(targetCents),
        saved: 0, deadline, color: '#1F5EFF', contributions: []
      });
      saveLocalState(true);
      closeUniversalModal();
      renderAllViews();
      showToast(`Fondo previsto «${name}» creado ✓`);
    }

    /** P2P -> Bolsillo category compensation (offsets original expense category for true net spend) */
    async function recordP2PCategoryCompensation(amountCents, categoryId, personName = 'Amigo', note = 'Reembolso P2P') {
      const absCents = Math.abs(Math.round(Number(amountCents || 0)));
      if (!(absCents > 0)) return null;
      const cat = allCats().some(c => c.id === categoryId) ? categoryId : 'ocio';
      const offsetExp = enrichTransactionMoney({
        id: 'cmp_' + uid(),
        amount_cents: -absCents,
        amount: Money.fromCents(-absCents),
        cat,
        method: 'bizum',
        note: `${note} · ${personName} #compensacion`,
        date: todayStr(),
        tripId: '',
        refund: false,
        isCompensation: true,
        ts: Date.now()
      }, 'exp');
      if (!Array.isArray(S.expenses)) S.expenses = [];
      S.expenses.push(offsetExp);
      await dbUpsertPersonalExpense(offsetExp);
      return offsetExp;
    }

    /** Minimum Bizum settlements wrapper (exact Subset-Sum DP) */
    function computeMinimumBizumSettlements(balancesCents, concept = 'Liquidación grupo') {
      const raw = typeof computeSimplifiedSettlementsCents === 'function' ? computeSimplifiedSettlementsCents(balancesCents) : [];
      return raw.map(t => ({
        ...t,
        amount: Money.fromCents(t.amount_cents),
        bizumText: `Hola ${t.from}, para cuadrar ${concept} sin transferencias extra toca ${fmt(Money.fromCents(t.amount_cents))} a ${t.to}.`
      }));
    }

    /** Payday 1-Tap Ritual ("Día de Nómina") */
    function hasPendingPaydayRitual(mk) {
      const targetMk = mk || monthKey(todayStr());
      const hasIncome = monthIncomeTotal(targetMk) > 0;
      const dcaPend = upcomingDcaCents(targetMk);
      return hasIncome && dcaPend > 0;
    }

    function renderPaydayRitualBannerHtml(mk) {
      if (!hasPendingPaydayRitual(mk)) return '';
      const dcaPend = upcomingDcaCents(mk);
      return `
        <div class="bento-card p-3.5 rounded-2xl border-l-4 border-l-secondary bg-secondary/5 flex flex-wrap items-center justify-between gap-2.5">
          <div class="min-w-0">
            <p class="text-xs font-extrabold text-on-surface">Día de Nómina · Reparto en 1 toque</p>
            <p class="text-[11px] text-on-surface-variant tabular-nums">Tienes <strong class="text-secondary">${fmt(Money.fromCents(dcaPend))}</strong> de DCA mensual pendiente de aportar.</p>
          </div>
          <button onclick="haptic('success'); executePaydayRitual('${mk}')" class="px-3.5 py-2 rounded-xl bg-secondary text-on-secondary text-xs font-extrabold active-scale flex-shrink-0">
            Ejecutar DCA ahora
          </button>
        </div>`;
    }

    async function executePaydayRitual(mk) {
      const targetMk = mk || monthKey(todayStr());
      const mTxs = monthInvestmentTransfers(targetMk).filter(t => t.kind !== 'withdraw');
      let count = 0;
      let totalCents = 0;
      const baseCur = S?.settings?.currency || 'EUR';
      for (const inv of (S.investments || [])) {
        if (!inv || inv.archived || !(inv.dca_monthly_cents > 0)) continue;
        const already = mTxs.filter(t => t.investment_id === inv.id).reduce((s, t) => s + Math.round(Number(t.amount_base_cents ?? t.amount_cents ?? 0)), 0);
        const rem = Math.max(0, inv.dca_monthly_cents - already);
        if (rem > 0) {
          const tx = {
            id: 'dca_' + uid(), db_id: null, investment_id: inv.id, from_account_id: 'acc_main',
            kind: 'deposit', amount_cents: rem, amount_base_cents: rem, currency: baseCur,
            date: todayStr(), note: `DCA mensual · ${inv.name}`, autoDcaId: inv.id, ts: Date.now()
          };
          S.investmentTransfers.push(tx);
          await dbUpsertPersonalInvestment(tx);
          count++;
          totalCents += rem;
        }
      }
      renderAllViews();
      showToast(count > 0 ? `Día de Nómina listo: ${fmt(Money.fromCents(totalCents))} invertido en ${count} activo(s) ✓` : 'Tu DCA de este mes ya estaba al día ✓');
    }

    /** Guided 2-Minute Weekly Check-in (3 steps) */
    function openWeeklyCheckinModal(step = 1) {
      const mk = viewMk || monthKey(todayStr());
      const recent = monthExpenses(mk).slice(-5).reverse();
      const p2p = computeP2PMetrics();
      const proj = computeEndOfMonthProjection(mk);
      let body = '';
      if (step === 1) {
        body = `
          <p class="text-xs font-bold text-primary uppercase">Paso 1 de 3 · Últimos gastos</p>
          <div class="flex flex-col gap-1.5 max-h-48 overflow-y-auto">
            ${recent.map(e => `<div class="p-2.5 rounded-xl bg-surface-container-low flex justify-between text-xs"><span class="font-bold truncate">${esc(cleanNoteText(e.note, catById(e.cat).name))}</span><strong class="tabular-nums privacy-val">−${fmt(e.amount)}</strong></div>`).join('') || '<p class="text-xs text-on-surface-variant">Sin gastos recientes esta semana.</p>'}
          </div>
          <button onclick="openWeeklyCheckinModal(2)" class="w-full py-3 rounded-2xl bg-primary text-on-primary font-extrabold text-sm active-scale">Siguiente: Deudas P2P →</button>`;
      } else if (step === 2) {
        body = `
          <p class="text-xs font-bold text-primary uppercase">Paso 2 de 3 · Saldo con amigos</p>
          <div class="grid grid-cols-2 gap-2.5">
            <div class="p-3 rounded-2xl bg-p2p-owed-soft"><p class="text-[10px] font-bold text-p2p-owed uppercase">Me deben</p><p class="text-base font-extrabold text-p2p-owed tabular-nums privacy-val">+${fmt(p2p.totalMeDeben)}</p></div>
            <div class="p-3 rounded-2xl bg-p2p-owe-soft"><p class="text-[10px] font-bold text-p2p-owe uppercase">Debo</p><p class="text-base font-extrabold text-p2p-owe tabular-nums privacy-val">−${fmt(p2p.totalQueDebo)}</p></div>
          </div>
          <button onclick="openWeeklyCheckinModal(3)" class="w-full py-3 rounded-2xl bg-primary text-on-primary font-extrabold text-sm active-scale">Siguiente: Confirmar ritmo →</button>`;
      } else {
        body = `
          <p class="text-xs font-bold text-secondary uppercase">Paso 3 de 3 · Ritmo seguro</p>
          <div class="p-4 rounded-2xl bg-surface-container-low text-center">
            <p class="text-xs text-on-surface-variant">Tu margen diario seguro</p>
            <p class="text-2xl font-extrabold text-on-surface tabular-nums privacy-val mt-1">${fmt0(Money.fromCents(Math.max(0, proj.dailySafeCents)))} / día</p>
          </div>
          <button onclick="toggleTodayNoSpendCheckin(); closeUniversalModal();" class="w-full py-3 rounded-2xl bg-secondary text-on-secondary font-extrabold text-sm active-scale">Confirmar check-in semanal ✓</button>`;
      }
      openUniversalModal(`
        <div class="flex flex-col gap-3.5">
          <div class="flex items-center justify-between pb-2 border-b border-outline-variant/25">
            <h3 class="font-headline-sm text-base font-extrabold text-on-surface">Check-in semanal (2 min)</h3>
            <button onclick="closeUniversalModal()" class="w-9 h-9 rounded-full text-on-surface-variant hover:bg-surface-container flex items-center justify-center">${ico('close', 'text-[18px]')}</button>
          </div>
          ${body}
        </div>
      `);
    }

    /** Monthly Financial Wrapped Summary Card */
    function openMonthlyWrappedModal(mk) {
      const targetMk = mk || viewMk || monthKey(todayStr());
      const exps = monthExpenses(targetMk);
      const totalExp = sumExp(exps);
      const totalInc = monthIncomeTotal(targetMk);
      const investedCents = monthInvestedNetCents(targetMk);
      const topCat = byCat(exps)[0];
      const sr = totalInc > 0 ? Math.round(((totalInc - totalExp) / totalInc) * 100) : 0;
      const p2p = computeP2PMetrics();

      openUniversalModal(`
        <div class="flex flex-col gap-4">
          <div class="flex items-center justify-between pb-2 border-b border-outline-variant/25">
            <h3 class="font-headline-sm text-base font-extrabold text-on-surface capitalize">Resumen · ${esc(monthLabel(targetMk))}</h3>
            <button onclick="closeUniversalModal()" class="w-9 h-9 rounded-full text-on-surface-variant hover:bg-surface-container flex items-center justify-center">${ico('close', 'text-[18px]')}</button>
          </div>
          <div class="hero-calm text-white p-5 rounded-3xl flex flex-col gap-3">
            <p class="text-[10px] font-extrabold uppercase tracking-widest text-white/75">TU WRAPPED DEL MES</p>
            <div class="grid grid-cols-2 gap-3">
              <div><p class="text-[11px] text-white/75">Ingresos</p><p class="text-lg font-extrabold tabular-nums privacy-val">+${fmt(totalInc)}</p></div>
              <div><p class="text-[11px] text-white/75">Gasto neto</p><p class="text-lg font-extrabold tabular-nums privacy-val">−${fmt(totalExp)}</p></div>
              <div><p class="text-[11px] text-white/75">Invertido</p><p class="text-lg font-extrabold text-emerald-200 tabular-nums privacy-val">${fmt(Money.fromCents(investedCents))}</p></div>
              <div><p class="text-[11px] text-white/75">Tasa ahorro</p><p class="text-lg font-extrabold tabular-nums">${sr}%</p></div>
            </div>
            <div class="pt-2.5 border-t border-white/15 flex justify-between text-xs">
              <span>Top categoría: <strong>${topCat ? esc(catById(topCat.cat).name) : '—'}</strong></span>
              <span class="tabular-nums privacy-val">P2P: <strong>${fmtSigned(p2p.balanceNeto)}</strong></span>
            </div>
          </div>
          <button onclick="closeUniversalModal()" class="w-full py-2.5 rounded-2xl bg-surface-container text-on-surface font-bold text-xs active-scale">Cerrar</button>
        </div>
      `);
    }
