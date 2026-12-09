/**
 * Release: v1.0.0
 * Fecha: Febrero 2026
 * Estado: Producción estable
 */

// DOM Interaction Script - depends on logic.js
// VERSIÓN CORREGIDA - Encoding UTF-8 + Validaciones + Mejoras

const elements = {};
let _previousVacProp = null; // Track previous vacation proportional value for explanation message
let _trackCalcTimer = null;

function resolveFiniquitoCapUF(paymentDateStr) {
    const targetDate = paymentDateStr || (elements.endDate && elements.endDate.value) || new Date().toISOString().slice(0, 10);
    if (typeof IndicatorsService !== 'undefined' && typeof IndicatorsService.getCapUFForDate === 'function') {
        return IndicatorsService.getCapUFForDate(targetDate, () => updateCalculations()).uf;
    }
    return (typeof CONSTANTS !== 'undefined' && CONSTANTS.UF) ? CONSTANTS.UF : 0;
}

function updateUfCapDisplay(ufVal) {
    const capEl = elements.ufCapValue || document.getElementById('ufCapValue');
    if (!capEl) return;
    const topeUF = typeof CONSTANTS !== 'undefined' ? CONSTANTS.TOPE_INDEMNIZACION : 90;
    const valorUF = ufVal || resolveFiniquitoCapUF();
    capEl.textContent = new Intl.NumberFormat('es-CL', { style: 'currency', currency: 'CLP' }).format(valorUF * topeUF);
}

function isFiniquitoActive() {
    const finiquitoContainer = document.getElementById('finiquito-calc-container');
    if (!finiquitoContainer) return true; // standalone page
    return !finiquitoContainer.classList.contains('hidden');
}

// Safe and dynamic reference to Validation module
const getV = () => (typeof window !== 'undefined' && window.Validation) ? window.Validation : (typeof Validation !== 'undefined' ? Validation : null);
const V = new Proxy({}, { get: (t, p) => (getV() ? getV()[p] : undefined) });

document.addEventListener('DOMContentLoaded', () => {

    // Initialize Elements
    elements.startDate = document.getElementById('startDate');
    elements.endDate = document.getElementById('endDate');

    // Inputs Desglosados
    elements.baseSalary = document.getElementById('baseSalary');
    elements.gratification = document.getElementById('gratification');
    elements.assignments = document.getElementById('assignments');

    elements.vacationPending = document.getElementById('vacationPending');
    elements.cause = document.getElementById('cause');
    elements.noticeGiven = document.getElementById('noticeGiven');
    elements.includeAssignmentsInVacation = document.getElementById('includeAssignmentsInVacation');
    elements.includeAssignmentsInIndemnity = document.getElementById('includeAssignmentsInIndemnity');

    // Results
    elements.totalAmount = document.getElementById('totalAmount');
    elements.totalAmountMobile = document.getElementById('totalAmountMobile');
    elements.yearsServiceAmount = document.getElementById('yearsServiceAmount');
    elements.afcRow = document.getElementById('afcRow');
    elements.afcAmount = document.getElementById('afcAmount');
    elements.noticeAmount = document.getElementById('noticeAmount');
    elements.vacationPropAmount = document.getElementById('vacationPropAmount');
    elements.vacationPendingAmount = document.getElementById('vacationPendingAmount');
    elements.antiquityOutput = document.getElementById('antiquityOutput');
    elements.totalVacationDaysOutput = document.getElementById('totalVacationDaysOutput');
    elements.vacationPendingDaysOutput = document.getElementById('vacationPendingDaysOutput');

    // Mobile Result Bar elements
    elements.mobileResultBar = document.getElementById('mobile-result-bar');
    elements.mobileResultValue = document.getElementById('mobile-result-value');

    // Advanced UI Hooks
    elements.toggleAdvanced = document.getElementById('toggleAdvanced');
    elements.advancedControls = document.getElementById('advancedControls');
    elements.advancedIcon = document.getElementById('advancedIcon');
    elements.ufCapValue = document.getElementById('ufCapValue');
    elements.lastUpdateDate = document.getElementById('lastUpdateDate');

    // Initialize UF Display and Dynamic Date
    updateUfCapDisplay();
    document.addEventListener('indicatorsUpdated', () => {
        updateUfCapDisplay();
        if (elements.baseSalary && elements.baseSalary.value) updateCalculations();
    });
    if (elements.lastUpdateDate) {
        const now = new Date();
        const months = ["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"];
        elements.lastUpdateDate.textContent = `Última actualización normativa: ${months[now.getMonth()]} ${now.getFullYear()}`;
    }

    if (elements.toggleAdvanced) {
        elements.toggleAdvanced.addEventListener('click', () => {
            const isHidden = elements.advancedControls.classList.toggle('hidden');
            elements.advancedIcon.textContent = isHidden ? 'expand_more' : 'expand_less';
        });
    }

    // New Pending Remuneration Outputs
    elements.pendingSalaryAmount = document.getElementById('pendingSalaryAmount');
    elements.daysWorkedOutput = document.getElementById('daysWorkedOutput');

    elements.btnVacationMinus = document.getElementById('btnVacationMinus');
    elements.btnVacationPlus = document.getElementById('btnVacationPlus');

    // Rows for toggling visibility/styling
    elements.yearsRow = document.getElementById('yearsRow');
    elements.noticeRow = document.getElementById('noticeRow');

    // Variable Salary Inputs
    elements.hasVariableSalary = document.getElementById('hasVariableSalary');
    elements.variableSalaryContainer = document.getElementById('variableSalaryContainer');

    // Buttons
    elements.btnLoadExample = document.getElementById('btnLoadExample');
    elements.btnClear = document.getElementById('btnClear');

    // Interconexión con Generador de Finiquito Notarial
    const btnGotoGen = document.getElementById('btn-goto-generator');
    if (btnGotoGen) {
        btnGotoGen.addEventListener('click', (e) => {
            e.preventDefault();
            const getCleanVal = (el) => el ? el.value.replace(/[^0-9]/g, '') : '';
            const params = new URLSearchParams();
            if (elements.startDate && elements.startDate.value) params.set('startDate', elements.startDate.value);
            if (elements.endDate && elements.endDate.value) params.set('endDate', elements.endDate.value);
            if (elements.baseSalary) params.set('baseSalary', getCleanVal(elements.baseSalary));
            if (elements.gratification) params.set('gratification', getCleanVal(elements.gratification));
            if (elements.assignments) params.set('assignments', getCleanVal(elements.assignments));
            if (elements.vacationPending) params.set('vacationDaysPending', elements.vacationPending.value);
            if (elements.cause) params.set('cause', elements.cause.value);
            window.location.href = 'generador-finiquito-chile?' + params.toString();
        });
    }

    // Variable Salary Outputs
    elements.varMonth1 = document.getElementById('varMonth1');
    elements.varMonth2 = document.getElementById('varMonth2');
    elements.varMonth3 = document.getElementById('varMonth3');
    elements.variableAverageOutput = document.getElementById('variableAverageOutput');

    // Fetch Holidays from JSON or Constants
    fetch('assets/holidays/holidays-2026.json')
        .then(response => response.json())
        .then(data => {
            window.HOLIDAYS_LIST = data;
            console.log('Holidays loaded:', data.length);
        })
        .catch(err => {
            console.warn('Could not load holidays JSON, using fallback from constants:', err);
            window.HOLIDAYS_LIST = (typeof CONSTANTS !== 'undefined' ? CONSTANTS.HOLIDAYS_2026 : []);
        });

    // ============================================
    // UNIFIED FORM & ADVANCED ACCORDION CONTROLS
    // ============================================
    
    // 1. Advanced Options Accordion Toggle
    const btnToggleAdvanced = document.getElementById('btnToggleAdvanced');
    const containerAdvanced = document.getElementById('containerAdvancedOptions');
    const iconToggleAdvanced = document.getElementById('iconToggleAdvanced');
    if (btnToggleAdvanced && containerAdvanced) {
        btnToggleAdvanced.addEventListener('click', () => {
            const isHidden = containerAdvanced.classList.toggle('hidden');
            if (iconToggleAdvanced) {
                iconToggleAdvanced.textContent = isHidden ? 'expand_more' : 'expand_less';
            }
        });
    }

    // 2. Minimum Salary Chip ($553.553 oficial 2026)
    const btnMinSalary = document.getElementById('btnMinSalary');
    if (btnMinSalary && elements.baseSalary) {
        btnMinSalary.addEventListener('click', () => {
            elements.baseSalary.value = '$ 553.553';
            elements.baseSalary.dispatchEvent(new Event('input', { bubbles: true }));
        });
    }

    // 3. Quick Date Helper: Set End Date to Today
    const btnDateToday = document.getElementById('btnDateToday');
    if (btnDateToday && elements.endDate) {
        btnDateToday.addEventListener('click', () => {
            const today = new Date();
            const yyyy = today.getFullYear();
            const mm = String(today.getMonth() + 1).padStart(2, '0');
            const dd = String(today.getDate()).padStart(2, '0');
            elements.endDate.value = `${yyyy}-${mm}-${dd}`;
            elements.endDate.dispatchEvent(new Event('change', { bubbles: true }));
        });
    }

    // 4. Seniority Preset Chips (1 touch: 1, 2, 3, 5 years)
    const presetYearButtons = document.querySelectorAll('.btn-preset-year');
    presetYearButtons.forEach(btn => {
        btn.addEventListener('click', () => {
            const years = parseInt(btn.dataset.years, 10) || 1;
            
            // Determine end date (use existing or fallback to today)
            let end = elements.endDate && elements.endDate.value ? new Date(elements.endDate.value + 'T00:00:00') : new Date();
            if (isNaN(end.getTime())) end = new Date();

            const endY = end.getFullYear();
            const endM = String(end.getMonth() + 1).padStart(2, '0');
            const endD = String(end.getDate()).padStart(2, '0');
            if (elements.endDate) elements.endDate.value = `${endY}-${endM}-${endD}`;

            // Calculate start date by subtracting years
            const start = new Date(end);
            start.setFullYear(start.getFullYear() - years);
            const startY = start.getFullYear();
            const startM = String(start.getMonth() + 1).padStart(2, '0');
            const startD = String(start.getDate()).padStart(2, '0');
            if (elements.startDate) elements.startDate.value = `${startY}-${startM}-${startD}`;

            // Trigger updates
            if (elements.startDate) elements.startDate.dispatchEvent(new Event('change', { bubbles: true }));
            if (elements.endDate) elements.endDate.dispatchEvent(new Event('change', { bubbles: true }));

            // Visual feedback: highlight active chip
            presetYearButtons.forEach(b => {
                b.classList.remove('active', 'bg-white', 'text-slate-700');
                b.classList.add('bg-white', 'text-slate-700');
            });
            btn.classList.remove('bg-white', 'text-slate-700');
            btn.classList.add('active');
        });
    });

    // 5. Mobile Smooth Scroll to Results
    const btnScrollToResults = document.getElementById('btnScrollToResults');
    if (btnScrollToResults) {
        btnScrollToResults.addEventListener('click', () => {
            const res = document.getElementById('resultados-finiquito');
            if (res) {
                res.scrollIntoView({ behavior: 'smooth', block: 'start' });
            }
        });
    }

    // Backwards-compatibility for tabButtons if loaded in older layouts
    const tabButtons = {
        contrato: document.getElementById('tabBtn-contrato'),
        ingresos: document.getElementById('tabBtn-ingresos'),
        avanzado: document.getElementById('tabBtn-avanzado')
    };
    const tabContents = {
        contrato: document.getElementById('tabContent-contrato'),
        ingresos: document.getElementById('tabContent-ingresos'),
        avanzado: document.getElementById('tabContent-avanzado')
    };
    const switchTab = (activeKey) => {
        Object.keys(tabContents).forEach(key => {
            if (tabContents[key]) tabContents[key].classList.toggle('hidden', key !== activeKey);
        });
    };
    Object.keys(tabButtons).forEach(key => {
        const btn = tabButtons[key];
        if (btn) btn.addEventListener('click', () => switchTab(key));
    });

    // ============================================
    // EVENT LISTENERS
    // ============================================

    // Explicitly listing all inputs to ensure event binding works
    const textInputs = [
        elements.startDate, elements.endDate, elements.baseSalary,
        elements.gratification, elements.assignments, elements.vacationPending,
        elements.hasVariableSalary, elements.varMonth1, elements.varMonth2, elements.varMonth3
    ];
    const selectInputs = [
        elements.cause, elements.noticeGiven,
        elements.includeAssignmentsInVacation, elements.includeAssignmentsInIndemnity
    ];

    const attachListener = (el, eventType) => {
        if (el) {
            el.addEventListener(eventType, (e) => {
                // Toggle Variable Salary Visibility
                if (e.target.id === 'hasVariableSalary') {
                    elements.variableSalaryContainer.classList.toggle('hidden', !e.target.checked);
                    if (!e.target.checked) {
                        elements.varMonth1.value = '';
                        elements.varMonth2.value = '';
                        elements.varMonth3.value = '';
                        // Force update to remove variable average from calculation
                        updateCalculations();
                    }
                }

                // Format money inputs with fintech live mask
                if (e.target.dataset.type === 'currency') {
                    const vMod = getV();
                    if (vMod && vMod.maskCurrency) {
                        vMod.maskCurrency(e.target);
                    }
                }

                updateCalculations();
            });
        }
    };

    // Attach fintech mask to all currency inputs in Finiquito
    const vMod = getV();
    if (vMod && vMod.attachCurrencyMask) {
        document.querySelectorAll('input[data-type="currency"]').forEach(input => {
            vMod.attachCurrencyMask(input);
        });
    }

    textInputs.forEach(el => attachListener(el, 'input'));
    selectInputs.forEach(el => attachListener(el, 'change'));

    // Also attach 'change' to checkbox/date for robustness
    if (elements.hasVariableSalary) attachListener(elements.hasVariableSalary, 'change');
    if (elements.noticeGiven) attachListener(elements.noticeGiven, 'change');
    if (elements.includeAssignmentsInVacation) attachListener(elements.includeAssignmentsInVacation, 'change');
    if (elements.startDate) attachListener(elements.startDate, 'change');
    if (elements.endDate) attachListener(elements.endDate, 'change');

    // ============================================
    // CRO: Alerta Contextual Inteligente Art. 161 (En Resultados)
    // ============================================
    window.updateArt161Context = function() {
        const causeEl = elements.cause || document.getElementById('cause');
        const is161 = causeEl && String(causeEl.value).startsWith('161');
        const isRenuncia = causeEl && String(causeEl.value).includes('159-2');
        const leadSec = document.getElementById('lead-section');
        const resultAlert = document.getElementById('art161ResultAlert');
        const renunciaAlert = document.getElementById('renunciaContextAlert');
        const renunciaResult = document.getElementById('renunciaResultCard');
        const expressCard = document.getElementById('art161ExpressCard');
        
        // Mostrar alerta en inputs y resultados si la causal es Renuncia Voluntaria (159-2)
        if (renunciaAlert) {
            renunciaAlert.classList.toggle('hidden', !isRenuncia);
        }
        if (renunciaResult) {
            renunciaResult.classList.toggle('hidden', !isRenuncia);
        }

        // Mostrar alerta en resultados si la causal es 161 y el finiquito fue calculado (lead-section visible)
        const isLeadVisible = leadSec && !leadSec.classList.contains('hidden');
        if (resultAlert) {
            resultAlert.classList.toggle('hidden', !is161 || !isLeadVisible);
        }
        if (expressCard) {
            expressCard.classList.toggle('hidden', !is161 || !isLeadVisible);
        }

        const leadTitle = document.getElementById('lead-title');
        const leadDesc = document.getElementById('lead-desc');
        const leadBtnText = document.getElementById('lead-btn-text');
        const leadSimBtn = document.getElementById('lead-simulator-btn');
        const leadCardBadge = document.getElementById('lead-card-badge');

        if (is161) {
            if (leadTitle) leadTitle.textContent = '¿Despido por Necesidades de la Empresa (Art. 161)?';
            if (leadDesc) leadDesc.innerHTML = 'Si los motivos económicos de tu carta de despido no están debidamente acreditados en tribunales, puedes exigir el <strong>recargo legal del 30%</strong> sobre tus años de servicio y evitar el descuento indebido de tu seguro de cesantía (AFC).';
            if (leadBtnText) leadBtnText.textContent = 'Calcular en el Simulador de Despido';
            if (leadSimBtn) leadSimBtn.href = 'simulador-despido-injustificado-chile';
            if (leadCardBadge) leadCardBadge.textContent = 'Recargo 30% al 100% · Devolución AFC';
        } else if (isRenuncia) {
            if (leadTitle) leadTitle.textContent = '¿Renuncia Voluntaria? Revisa tus Derechos Legales';
            if (leadDesc) leadDesc.innerHTML = 'Recuerda que al renunciar no recibes años de servicio, pero <strong>deben pagarte el 100% de tus vacaciones proporcionales y días trabajados</strong>. Genera tu carta formal o consulta tus derechos.';
            if (leadBtnText) leadBtnText.textContent = 'Generar Carta de Renuncia Gratis';
            if (leadSimBtn) leadSimBtn.href = 'carta-de-renuncia-chile';
            if (leadCardBadge) leadCardBadge.textContent = 'Modelo Notaría & Mi DT';
        } else {
            if (leadTitle) leadTitle.textContent = '¿Dudas sobre el cálculo o causal de tu despido?';
            if (leadDesc) leadDesc.innerHTML = 'Revisa en nuestro simulador forense si tu desvinculación califica para <strong>recargo legal del 30% al 100%</strong> (Art. 168), nulidad de despido (Ley Bustos) y restitución de fondos previsionales.';
            if (leadBtnText) leadBtnText.textContent = 'Evaluar en el Simulador de Despido';
            if (leadSimBtn) leadSimBtn.href = 'simulador-despido-injustificado-chile';
            if (leadCardBadge) leadCardBadge.textContent = 'Simulación Forense Completa';
        }
    };

    function updateArt161Context() {
        if (typeof window.updateArt161Context === 'function') {
            window.updateArt161Context();
        }
    }

    if (elements.cause) {
        elements.cause.addEventListener('change', updateArt161Context);
    }
    updateArt161Context();

    window.activarLeadArt161 = function(e) {
        if (e) e.preventDefault();
        const leadSec = document.getElementById('lead-section');
        if (leadSec) {
            leadSec.classList.remove('hidden');
            leadSec.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
    };

    // Advanced Toggles Listeners
    elements.enableIAS = document.getElementById('enableIAS');
    elements.enableNotice = document.getElementById('enableNotice');
    elements.enablePending = document.getElementById('enablePending');
    elements.simulateAFC = document.getElementById('simulateAFC');

    if (elements.enableIAS) elements.enableIAS.addEventListener('change', updateCalculations);
    if (elements.enableNotice) elements.enableNotice.addEventListener('change', updateCalculations);
    if (elements.enablePending) elements.enablePending.addEventListener('change', updateCalculations);
    if (elements.simulateAFC) elements.simulateAFC.addEventListener('change', updateCalculations);

    // ============================================
    // GRATIFICATION AUTO-CALC & CAP (2026 Rules)
    // ============================================

    if (elements.baseSalary && elements.gratification) {
        // Auto-calculate 25% capped when Base Salary changes
        elements.baseSalary.addEventListener('input', () => {
            const base = parseInt(elements.baseSalary.value.replace(/\D/g, '')) || 0;

            // Calculate Cap Dynamically: (TOPE_GRATIFICACION * IMM) / 12
            const topeGrat = typeof CONSTANTS !== 'undefined' ? CONSTANTS.TOPE_GRATIFICACION : 4.75;
            const imm = typeof CONSTANTS !== 'undefined' ? CONSTANTS.IMM : 553553;
            const legalCap = Math.round((topeGrat * imm) / 12);

            // Formula: 25% of Base, capped
            const calculated = Math.min(Math.round(base * 0.25), legalCap);

            elements.gratification.value = '$ ' + new Intl.NumberFormat('es-CL').format(calculated);
            // El listener genérico corre antes de actualizar la gratificación: se recalcula con el valor nuevo
            updateCalculations();
        });

        // Enforce Hard Cap on Manual Input
        elements.gratification.addEventListener('input', (e) => {
            let val = parseInt(e.target.value.replace(/\D/g, '')) || 0;

            // Calculate Cap Dynamically
            const topeGrat = typeof CONSTANTS !== 'undefined' ? CONSTANTS.TOPE_GRATIFICACION : 4.75;
            const imm = typeof CONSTANTS !== 'undefined' ? CONSTANTS.IMM : 553553;
            const legalCap = Math.round((topeGrat * imm) / 12);

            if (val > legalCap) {
                val = legalCap;
                // Clamp visual value
                e.target.value = '$ ' + new Intl.NumberFormat('es-CL').format(val);
            }
        });
    }

    // ============================================
    // VACATION +/- BUTTONS
    // ============================================

    if (elements.btnVacationMinus) {
        elements.btnVacationMinus.addEventListener('click', () => {
            let val = parseFloat(elements.vacationPending.value) || 0;
            elements.vacationPending.value = Math.max(0, val - 0.5).toFixed(1);
            updateCalculations();
        });
    }

    if (elements.btnVacationPlus) {
        elements.btnVacationPlus.addEventListener('click', () => {
            let val = parseFloat(elements.vacationPending.value) || 0;
            elements.vacationPending.value = (val + 0.5).toFixed(1);
            updateCalculations();
        });
    }

    // ============================================
    // DATE VALIDATION
    // ============================================

    // Date validation is handled inline and non-intrusively during updateCalculations via Validation module.

    // ============================================
    // ACTION BUTTONS
    // ============================================

    // Helper to load realistic representative Chilean example (Buk.cl model)
    function loadPreloadedExample() {
        const today = new Date();
        const endY = today.getFullYear();
        const endM = String(today.getMonth() + 1).padStart(2, '0');
        const endD = String(today.getDate()).padStart(2, '0');
        
        // 2 years of seniority as standard representative Chilean case
        const startY = endY - 2;
        
        if (elements.startDate) elements.startDate.value = `${startY}-${endM}-${endD}`;
        if (elements.endDate) elements.endDate.value = `${endY}-${endM}-${endD}`;
        if (elements.baseSalary) elements.baseSalary.value = '$ 850.000';
        if (elements.gratification) elements.gratification.value = '$ 212.500';
        if (elements.assignments) elements.assignments.value = '$ 0';
        if (elements.vacationPending) elements.vacationPending.value = '5';
        if (elements.cause) elements.cause.value = '161';
        if (elements.noticeGiven) elements.noticeGiven.checked = false;

        // Highlight the 2-year preset chip
        document.querySelectorAll('.btn-preset-year').forEach(b => {
            if (b.dataset.years === '2') {
                b.classList.remove('bg-white', 'text-slate-700');
                b.classList.add('active');
            } else {
                b.classList.remove('active');
                b.classList.add('bg-white', 'text-slate-700');
            }
        });

        updateCalculations();

        // En móvil el total queda muy abajo del formulario: llevar la vista al resultado
        if (window.matchMedia('(max-width: 1023px)').matches) {
            const resultPanel = document.getElementById('resultados-finiquito');
            if (resultPanel) resultPanel.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
    }

    if (elements.btnLoadExample) {
        elements.btnLoadExample.addEventListener('click', () => {
            loadPreloadedExample();
        });
    }

    if (elements.btnClear) {
        elements.btnClear.addEventListener('click', () => {
            // Reset standard inputs
            const inputsToClear = [
                elements.startDate, elements.endDate, elements.baseSalary,
                elements.gratification, elements.assignments, elements.vacationPending,
                elements.varMonth1, elements.varMonth2, elements.varMonth3
            ];

            inputsToClear.forEach(input => {
                if (input) input.value = '';
            });

            // Reset Toggle inputs
            if (elements.noticeGiven) elements.noticeGiven.checked = false;
            if (elements.hasVariableSalary) {
                elements.hasVariableSalary.checked = false;
                if (elements.variableSalaryContainer) {
                    elements.variableSalaryContainer.classList.add('hidden');
                }
            }
            // Reset Cause
            if (elements.cause) elements.cause.value = '161';

            // Reset preset chips
            document.querySelectorAll('.btn-preset-year').forEach(b => {
                b.classList.remove('active');
                b.classList.add('bg-white', 'text-slate-700');
            });

            // Trigger update to clear results
            updateCalculations();
        });
    }

    // ============================================
    // SCROLL LISTENER FOR MOBILE BAR
    // ============================================
    window.addEventListener('scroll', () => {
        const mobileBar = elements.mobileResultBar || document.getElementById('mobile-result-bar');
        if (!mobileBar) return;

        let hasValidResult = false;
        if (isFiniquitoActive()) {
            const mobileVal = elements.mobileResultValue || document.getElementById('mobile-result-value');
            const txt = mobileVal ? mobileVal.textContent.trim() : '';
            hasValidResult = txt && txt !== '$0' && txt !== '$ —' && txt !== '$ — CLP';
        } else {
            const sueldoNetEl = document.getElementById('headerNetSalary');
            const txt = sueldoNetEl ? sueldoNetEl.textContent.trim() : '';
            hasValidResult = txt && txt !== '$0';
        }

        // Show after 200px of scroll if there is an active calculated result
        if (window.scrollY > 200 && hasValidResult) {
            mobileBar.classList.remove('translate-y-full');
        } else {
            mobileBar.classList.add('translate-y-full');
        }
    });

    // Initialize - Preload realistic editable example (Buk.cl model)
    const hasExistingData = (elements.startDate && elements.startDate.value) || (elements.baseSalary && elements.baseSalary.value);
    if (!hasExistingData) {
        loadPreloadedExample();
    } else {
        updateCalculations();
    }
});

// ============================================
// MAIN UPDATE FUNCTION
// ============================================

function updateCalculations() {
    if (!elements.baseSalary) return;

    // Reset PDF and Lead section visibility on every update
    document.querySelector('#finiquito-calc-container #pdf-section')?.classList.add('hidden');
    document.getElementById('lead-section')?.classList.add('hidden');
    document.getElementById('print-template-finiquito')?.classList.add('hidden');

    const V = getV();
    if (!V) return;

    // Helper for formatting currency (safe — never NaN)
    const format = (n) => V.formatCLPSafe(n);

    // Safe parsers using Validation module
    const parseCurrency = (el) => V.safeCurrency(el?.value);
    const parseFloatSafe = (el) => V.safeNumber(el?.value);

    // ============================================
    // VALIDATION (Day 2)
    // ============================================

    V.clearAllErrors();
    let validationFailed = false;

    // If essential fields are empty, show placeholders (existing behavior)
    if (!elements.startDate.value || !elements.endDate.value || !elements.baseSalary.value) {
        // Set Empty States
        if (elements.totalAmount) elements.totalAmount.textContent = "$ — CLP";
        if (elements.totalAmountMobile) elements.totalAmountMobile.textContent = "$ —";
        if (elements.yearsServiceAmount) elements.yearsServiceAmount.textContent = "$ — CLP";
        if (elements.noticeAmount) elements.noticeAmount.textContent = "$ — CLP";
        if (elements.vacationPropAmount) elements.vacationPropAmount.textContent = "$ — CLP";
        if (elements.vacationPendingAmount) elements.vacationPendingAmount.textContent = "$ — CLP";

        // Pending Remuneration
        if (elements.pendingSalaryAmount) elements.pendingSalaryAmount.textContent = "$ — CLP";
        if (elements.daysWorkedOutput) elements.daysWorkedOutput.textContent = "— DÍAS TRABAJADOS";

        // Totals Panel
        if (elements.antiquityOutput) elements.antiquityOutput.textContent = "— años, — meses";
        if (elements.totalVacationDaysOutput) elements.totalVacationDaysOutput.textContent = "— días corridos";

        // Mobile Sticky Bar reset if finiquito active
        if (isFiniquitoActive()) {
            const mobileVal = elements.mobileResultValue || document.getElementById('mobile-result-value');
            if (mobileVal) mobileVal.textContent = "$0";
            const mobileBar = elements.mobileResultBar || document.getElementById('mobile-result-bar');
            if (mobileBar) mobileBar.classList.add('translate-y-full');
        }

        // Reset Styles
        if (elements.yearsRow) {
            elements.yearsRow.classList.remove('opacity-50', 'line-through');
            elements.yearsRow.removeAttribute('title');
        }
        if (elements.noticeRow) {
            elements.noticeRow.classList.remove('opacity-50', 'line-through');
        }

        return; // Stop here, do not attempt calculation
    }

    // Validate salary > 0
    if (elements.baseSalary.value.trim() !== '') {
        const salVal = V.safeCurrency(elements.baseSalary.value);
        if (salVal <= 0) {
            V.showFieldError(elements.baseSalary, 'Ingresa un sueldo mayor a $0');
            validationFailed = true;
        }
    }

    // Validate date order
    if (!V.requireDateOrder(elements.startDate, elements.endDate)) {
        validationFailed = true;
    }

    // Validate vacation days: 0-90
    if (elements.vacationPending && elements.vacationPending.value.trim() !== '') {
        const vd = V.safeNumber(elements.vacationPending.value);
        if (vd < 0 || vd > 90) {
            V.showFieldError(elements.vacationPending, 'Máximo 90 días de vacaciones');
            validationFailed = true;
        }
    }

    if (validationFailed) return;

    // ============================================
    // PARSE INPUTS
    // ============================================

    const baseSalary = parseCurrency(elements.baseSalary);
    const gratification = parseCurrency(elements.gratification);
    const assignments = parseCurrency(elements.assignments);
    const vacationDaysPending = parseFloatSafe(elements.vacationPending);

    // Variable Salary Calculation
    let variableAverage = 0;
    if (elements.hasVariableSalary && elements.hasVariableSalary.checked) {
        const v1 = parseCurrency(elements.varMonth1);
        const v2 = parseCurrency(elements.varMonth2);
        const v3 = parseCurrency(elements.varMonth3);

        let sum = v1 + v2 + v3;
        variableAverage = Math.round(sum / 3);

        if (elements.variableAverageOutput) {
            elements.variableAverageOutput.textContent = format(variableAverage);
        }
    } else {
        variableAverage = 0;
        if (elements.variableAverageOutput) {
            elements.variableAverageOutput.textContent = '$0';
        }
    }


    // ============================================
    // CALCULATE (with error handling)
    // ============================================

    try {
        // FiniquitoCalculator is available globally from logic.js
        // If logic.js is not loaded, this will throw
        if (typeof FiniquitoCalculator === 'undefined') {
            throw new Error('FiniquitoCalculator logic is not loaded');
        }

        const rawCause = elements.cause?.value ?? '161';
        const cause = rawCause.replace(/\D/g, '') || '161';

        const capUF = resolveFiniquitoCapUF(elements.endDate.value);
        updateUfCapDisplay(capUF);

        const calculator = new FiniquitoCalculator({
            startDate: elements.startDate.value, // YYYY-MM-DD
            endDate: elements.endDate.value,     // YYYY-MM-DD
            baseSalary,
            gratification,
            assignments,
            variableAverage,
            vacationDaysPending: vacationDaysPending,
            cause: cause,
            noticeGiven: elements.noticeGiven.checked,
            includeAssignmentsInVacation: elements.includeAssignmentsInVacation ?
                elements.includeAssignmentsInVacation.checked : false,
            includeAssignmentsInIndemnity: elements.includeAssignmentsInIndemnity ?
                elements.includeAssignmentsInIndemnity.checked : true,
            enableIAS: readBool(elements.enableIAS, true),
            enableNotice: readBool(elements.enableNotice, true),
            enablePending: readBool(elements.enablePending, true),
            simulateAFC: readBool(elements.simulateAFC, true),
            ufValue: capUF,
            holidays: window.HOLIDAYS_LIST
        });

        const results = calculator.calculate();

        if (elements.totalAmount) elements.totalAmount.textContent = format(results.total);
        if (elements.totalAmountMobile) elements.totalAmountMobile.textContent = format(results.total).replace(' CLP', '');

        // Update Mobile Bottom Bar if exists and finiquito is active
        if (isFiniquitoActive()) {
            const mobileVal = elements.mobileResultValue || document.getElementById('mobile-result-value');
            if (mobileVal) {
                mobileVal.textContent = format(results.total).replace(' CLP', '');
            }
            const mobileLabel = document.getElementById('mobile-result-label');
            if (mobileLabel) {
                mobileLabel.textContent = 'Total Finiquito';
            }
            const mobilePercentage = document.getElementById('mobile-result-percentage');
            if (mobilePercentage) {
                mobilePercentage.textContent = '';
                mobilePercentage.classList.add('hidden');
            }
            const mobileBar = elements.mobileResultBar || document.getElementById('mobile-result-bar');
            if (mobileBar && window.scrollY > 200 && results.total > 0) {
                mobileBar.classList.remove('translate-y-full');
            }
        }

        if (elements.yearsServiceAmount) elements.yearsServiceAmount.textContent = format(results.indemnities.yearsOfService.total);

        // AFC Deduction Row Update
        if (elements.afcRow && elements.afcAmount) {
            if (results.afc.applied && results.afc.total > 0) {
                elements.afcRow.classList.remove('hidden');
                elements.afcAmount.textContent = `- ${format(results.afc.total)}`;
                elements.afcRow.title = results.afc.reason;
            } else {
                elements.afcRow.classList.add('hidden');
            }
        }

        if (elements.noticeAmount) elements.noticeAmount.textContent = format(results.indemnities.notice.total);
        if (elements.vacationPropAmount) elements.vacationPropAmount.textContent = format(results.indemnities.vacation.proportionalTotal);
        if (elements.vacationPendingAmount) elements.vacationPendingAmount.textContent = format(results.indemnities.vacation.pendingTotal);

        // Pending Remuneration
        if (elements.pendingSalaryAmount) elements.pendingSalaryAmount.textContent = format(results.pendingRemuneration.total);
        if (elements.daysWorkedOutput) elements.daysWorkedOutput.textContent = `${results.pendingRemuneration.daysWorked} DÍAS TRABAJADOS`;

        // Update Totals Panel (Non-monetary)
        if (elements.antiquityOutput) {
            const years = results.serviceTime.years;
            const months = results.serviceTime.months;

            if (isNaN(years) || isNaN(months)) {
                elements.antiquityOutput.textContent = "— años, — meses";
            } else {
                elements.antiquityOutput.textContent = `${years} años, ${months} meses`;
            }
        }

        // Días de cada fila de vacaciones: los proporcionales (desde el último aniversario) y los pendientes
        // (años anteriores) por separado, cada uno con los días corridos que se pagan en su monto
        if (elements.totalVacationDaysOutput) {
            const fmt = new Intl.NumberFormat('es-CL', { maximumFractionDigits: 2 });
            const vi = results.vacationIndemnity;
            const vacDays = parseFloat(vi.totalCalendarDays);
            const busDays = parseFloat(vi.totalBusinessDays);
            const propBus = parseFloat(vi.proportionalDays) || 0;
            const pendBus = parseFloat(vi.pendingDays) || 0;
            const ratio = busDays > 0 ? propBus / busDays : 0;
            const propCal = isNaN(vacDays) ? NaN : vacDays * ratio;
            const pendCal = isNaN(vacDays) ? NaN : vacDays - propCal;
            elements.totalVacationDaysOutput.textContent = isNaN(vacDays) ? "Desde el último aniversario" :
                `Desde el último aniversario: ${fmt.format(propBus)} hábiles = ${fmt.format(propCal)} días corridos`;
            elements.totalVacationDaysOutput.title = 'Total de vacaciones (proporcionales y pendientes): ' + vi.details;
            if (elements.vacationPendingDaysOutput) {
                elements.vacationPendingDaysOutput.textContent = isNaN(vacDays) || pendBus <= 0 ? "Días anteriores devengados" :
                    `De años anteriores: ${fmt.format(pendBus)} hábiles = ${fmt.format(pendCal)} días corridos`;
            }
        }

        // ============================================
        // STYLING LOGIC (Educational)
        // ============================================

        // Years of Service
        if (elements.yearsRow) {
            if (results.yearsOfServiceIndemnity.total === 0) {
                elements.yearsRow.classList.add('opacity-50', 'line-through');
                elements.yearsRow.title = results.yearsOfServiceIndemnity.reason;
            } else {
                elements.yearsRow.classList.remove('opacity-50', 'line-through');
                elements.yearsRow.title = `${results.yearsOfServiceIndemnity.yearsUsed} años computados (Tope 11)`;
            }
        }

        // Notice
        if (elements.noticeRow) {
            if (results.noticeIndemnity.total === 0) {
                elements.noticeRow.classList.add('opacity-50', 'line-through');
                elements.noticeRow.title = results.noticeIndemnity.reason;
            } else {
                elements.noticeRow.classList.remove('opacity-50', 'line-through');
            }
        }

        // ============================================
        // VACATION EXPLANATION MESSAGE
        // ============================================

        const currentVacProp = results.vacationIndemnity.proportionalTotal;
        const vacMsgId = 'vacationExplanationMsg';
        let existingMsg = document.getElementById(vacMsgId);

        // CONDICIÓN 1: Transición de >0 a 0 (usuario movió fecha)
        const isTransition = _previousVacProp !== null && _previousVacProp > 0 && currentVacProp === 0;

        // CONDICIÓN 2: Año cerrado / aniversario (carga directa con fecha exacta)
        const svcYears = results.serviceTime.years;
        const svcMonths = results.serviceTime.months;
        const isExactAnniversary = currentVacProp === 0 && svcYears >= 1 && svcMonths === 0;

        if (isTransition || isExactAnniversary) {
            // Show explanation message
            if (!existingMsg) {
                existingMsg = document.createElement('div');
                existingMsg.id = vacMsgId;
                existingMsg.className = 'mt-3 p-3 rounded-xl bg-amber-50 border border-amber-300 flex items-start gap-2.5 text-slate-800 shadow-2xs';

                const icon = document.createElement('span');
                icon.textContent = '⚠️';
                icon.className = 'flex-shrink-0 text-sm mt-0.5 text-amber-700';

                const text = document.createElement('p');
                text.className = 'text-xs text-amber-950 leading-relaxed font-normal m-0';
                text.textContent = 'Al completar un nuevo año laboral, las vacaciones dejan de ser proporcionales y pasan a considerarse vacaciones del período siguiente. Por eso este ítem puede desaparecer del cálculo. ';

                const guideLink = document.createElement('a');
                guideLink.href = 'calculadora-vacaciones';
                guideLink.className = 'underline font-bold text-amber-900 hover:text-amber-950 transition-colors ml-1';
                guideLink.textContent = 'Ver guía completa';
                text.appendChild(guideLink);

                existingMsg.appendChild(icon);
                existingMsg.appendChild(text);

                // Insert after the vacation proportional row
                const vacPropRow = elements.vacationPropAmount ? elements.vacationPropAmount.closest('[class*="flex"]') : null;
                if (vacPropRow && vacPropRow.parentNode) {
                    vacPropRow.parentNode.insertBefore(existingMsg, vacPropRow.nextSibling);
                }
            }
        } else {
            // Hide explanation message
            if (existingMsg) {
                existingMsg.remove();
            }
        }

        _previousVacProp = currentVacProp;

        // ============================================
        // ANALYTICS TRACKING (optional)
        // ============================================

        trackCalculation(results);

        // PDF and Lead capture activation
        window.resultadoActualMonto = format(results.total);
        var causeSelect = document.getElementById('cause');
        var causeText = causeSelect && causeSelect.selectedIndex >= 0 ? causeSelect.options[causeSelect.selectedIndex].text : 'No especificada';
        var antiqText = document.getElementById('antiquityOutput') ? document.getElementById('antiquityOutput').textContent.trim() : '';
        window.resultadoDesgloseLead = 'Causal: ' + causeText + (antiqText ? ' | Antiguedad: ' + antiqText : '') + ' | Estimacion: ' + format(results.total);
        document.querySelector('#finiquito-calc-container #pdf-section')?.classList.remove('hidden');
        document.getElementById('lead-section')?.classList.remove('hidden');

        // Art 161 Recargo Calculation & Display in Results
        const is161 = (causeSelect && String(causeSelect.value).startsWith('161')) || (elements.cause && String(elements.cause.value).startsWith('161'));
        const resultAlert = document.getElementById('art161ResultAlert');
        const recargoEl = document.getElementById('art161RecargoAmount');
        const expressCard = document.getElementById('art161ExpressCard');
        const expressAmountEl = document.getElementById('art161ExpressAmount');

        const ias = (results.indemnities && results.indemnities.yearsOfService) ? results.indemnities.yearsOfService.total : 0;
        const recargo = ias > 0 ? Math.round(ias * 0.3) : 0;
        window.resultadoRecargo30Monto = recargo > 0 ? format(recargo) : '0';

        if (is161) {
            if (resultAlert) resultAlert.classList.remove('hidden');
            if (recargoEl) {
                recargoEl.textContent = recargo > 0 ? ('+' + format(recargo)) : 'Aplica sobre años de servicio';
            }
            if (expressCard) expressCard.classList.remove('hidden');
            if (expressAmountEl) {
                expressAmountEl.textContent = recargo > 0 ? ('+' + format(recargo)) : 'Consultar monto';
            }
            if (typeof gtag === 'function' && !window._leadCtaViewTracked) {
                window._leadCtaViewTracked = true;
                gtag('event', 'view_lead_cta', {
                    event_category: 'lead',
                    event_label: 'Finiquito Art 161 Express Card'
                });
            }
        } else {
            if (resultAlert) resultAlert.classList.add('hidden');
            if (expressCard) expressCard.classList.add('hidden');
        }

        if (typeof window.updateArt161Context === 'function') {
            window.updateArt161Context();
        }

        // Populate print template
        const printDate = new Date().toLocaleDateString('es-CL');
        if (document.getElementById('print-date-finiquito')) {
            document.getElementById('print-date-finiquito').textContent = printDate;
            
            // Fill inputs
            document.getElementById('print-input-start-date').textContent = document.getElementById('startDate').value;
            document.getElementById('print-input-end-date').textContent = document.getElementById('endDate').value;
            document.getElementById('print-input-antiquity').textContent = document.getElementById('antiquityOutput').textContent;
            document.getElementById('print-input-cause').textContent = document.getElementById('cause').options[document.getElementById('cause').selectedIndex].text;
            document.getElementById('print-input-base-salary').textContent = format(baseSalary);
            document.getElementById('print-input-gratification').textContent = format(gratification);
            document.getElementById('print-input-assignments').textContent = format(assignments);
            document.getElementById('print-input-vacation-pending').textContent = `${vacationDaysPending} días`;

            // Fill breakdown rows
            document.getElementById('print-row-ias').textContent = format(results.indemnities.yearsOfService.total);
            document.getElementById('print-row-notice').textContent = format(results.indemnities.notice.total);
            document.getElementById('print-row-vacation-prop').textContent = format(results.indemnities.vacation.proportionalTotal);
            document.getElementById('print-row-vacation-pending').textContent = format(results.indemnities.vacation.pendingTotal);
            document.getElementById('print-row-pending-salary').textContent = format(results.pendingRemuneration.total);
            
            const afcPrintRow = document.getElementById('print-row-afc-container');
            if (afcPrintRow) {
                if (results.afc.applied && results.afc.total > 0) {
                    afcPrintRow.classList.remove('hidden');
                    document.getElementById('print-row-afc').textContent = `-${format(results.afc.total)}`;
                } else {
                    afcPrintRow.classList.add('hidden');
                }
            }
            
            document.getElementById('print-row-total').textContent = format(results.total);

            // Make this print template active
            document.getElementById('print-template-finiquito').classList.remove('hidden');
            document.getElementById('print-template-sueldo')?.classList.add('hidden');
        }

    } catch (error) {
        console.error('Error en cálculo de finiquito:', error);
        if (typeof window !== 'undefined') {
            window.__lastFiniquitoError = {
                message: error.message,
                stack: error.stack,
                timestamp: new Date().toISOString()
            };
        }

        // Show user-friendly error
        if (elements.totalAmount) {
            elements.totalAmount.textContent = "Error en cálculo";
            elements.totalAmount.classList.add('text-red-500');
        }
        if (elements.totalAmountMobile) {
            elements.totalAmountMobile.textContent = "Error";
            elements.totalAmountMobile.classList.add('text-red-500');
        }

        // Optional: Show alert for critical errors
        // alert('Hubo un error al calcular. Por favor verifica los datos ingresados.');
    }
}

// ============================================
// ANALYTICS TRACKING
// ============================================

function trackCalculation(results) {
    if (_trackCalcTimer) clearTimeout(_trackCalcTimer);
    _trackCalcTimer = setTimeout(() => {
        // Google Analytics
        if (typeof gtag !== 'undefined') {
            gtag('event', 'calculate_finiquito', {
                'event_category': 'Calculator',
                'event_label': results.economics.isCapped ? 'capped_salary' : 'normal_salary',
                'value': Math.round(results.total)
            });
        }

        // Facebook Pixel
        if (typeof fbq !== 'undefined') {
            fbq('track', 'Calculate', {
                content_name: 'Finiquito',
                value: results.total,
                currency: 'CLP'
            });
        }

        console.log('Cálculo completado:', {
            total: results.total,
            antiguedad: `${results.serviceTime.years} años, ${results.serviceTime.months} meses`,
            salaryCapped: results.economics.isCapped
        });
    }, 1500);
}

// ============================================
// UTILITY FUNCTIONS
// ============================================

// Helper for Robust Boolean Reading
function readBool(el, defaultValue = true) {
    if (!el) return defaultValue;
    const type = (el.getAttribute('type') || '').toLowerCase();
    if (type === 'checkbox' || type === 'radio') return !!el.checked;
    const v = (el.value ?? '').toString().toLowerCase().trim();
    if (v === '') return defaultValue;
    return (v === 'true' || v === '1' || v === 'yes' || v === 'on');
}

// Format number as Chilean Pesos
function formatChileanPesos(amount) {
    return new Intl.NumberFormat('es-CL', {
        style: 'currency',
        currency: 'CLP',
        minimumFractionDigits: 0,
        maximumFractionDigits: 0
    }).format(amount);
}

// Copy result to clipboard
function copyResultToClipboard() {
    if (!elements.totalAmount) return;

    const text = elements.totalAmount.textContent;

    if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(() => {
            showNotification('¡Resultado copiado al portapapeles!', 'success');
        }).catch(err => {
            console.error('Error copiando:', err);
        });
    }
}

// Show notification (simple version - you can improve this)
function showNotification(message, type = 'info') {
    console.log(`[${type.toUpperCase()}] ${message}`);
    // TODO: Implement visual notification
}

// Recalcular finiquito cuando los indicadores económicos se actualizan
document.addEventListener('indicatorsUpdated', () => {
    if (isFiniquitoActive() && typeof updateCalculations === 'function') {
        updateCalculations();
    }
});

// ==========================================
// MODAL EXPRESS ASESORÍA LEGAL FINIQUITO
// ==========================================
window.openModalLeadFiniquito = function() {
    const modal = document.getElementById('modal-lead-finiquito');
    if (!modal) return;
    
    const finiquitoMontoEl = document.getElementById('modal-finiquito-monto');
    const recargoMontoEl = document.getElementById('modal-recargo-monto');
    const causalTextoEl = document.getElementById('modal-causal-texto');
    
    const formatCurrencyPrefix = function(val, defaultVal) {
        if (!val || val === '0') return defaultVal;
        const clean = String(val).replace(/^[+$]+/, '');
        return clean ? ('$' + clean) : defaultVal;
    };
    if (finiquitoMontoEl) finiquitoMontoEl.textContent = formatCurrencyPrefix(window.resultadoActualMonto, '$0');
    if (recargoMontoEl) recargoMontoEl.textContent = window.resultadoRecargo30Monto ? ('+' + formatCurrencyPrefix(window.resultadoRecargo30Monto, '$0')) : '+$0';
    
    const causeSelect = document.getElementById('cause');
    if (causalTextoEl && causeSelect && causeSelect.selectedIndex >= 0) {
        causalTextoEl.textContent = causeSelect.options[causeSelect.selectedIndex].text;
    }
    
    modal.classList.remove('hidden');
    document.body.style.overflow = 'hidden';
    
    if (typeof gtag === 'function') {
        gtag('event', 'click_lead_cta', {
            event_category: 'lead',
            event_label: 'Open Modal Express Finiquito'
        });
    }
    
    setTimeout(function() {
        const nameInput = document.getElementById('modal-lead-nombre');
        if (nameInput) nameInput.focus();
    }, 120);
};

window.closeModalLeadFiniquito = function() {
    const modal = document.getElementById('modal-lead-finiquito');
    if (modal) {
        modal.classList.add('hidden');
        document.body.style.overflow = '';
    }
};

window.enviarModalLeadFiniquito = function(event) {
    if (event) event.preventDefault();
    
    const privacyCheck = document.getElementById('modal-lead-privacy');
    if (privacyCheck && !privacyCheck.checked) {
        alert('Debes aceptar la Política de Privacidad para continuar.');
        return;
    }
    
    const nombre = document.getElementById('modal-lead-nombre').value.trim();
    const correo = document.getElementById('modal-lead-correo').value.trim();
    const telefono = document.getElementById('modal-lead-telefono').value.trim();
    
    if (!nombre || !correo || !telefono) {
        alert('Por favor completa todos los campos requeridos.');
        return;
    }
    
    const btn = document.getElementById('btn-submit-modal-lead');
    const originalBtnText = btn ? btn.innerHTML : 'Enviar';
    if (btn) {
        btn.disabled = true;
        btn.innerText = 'Enviando solicitud...';
    }
    
    const causeSelect = document.getElementById('cause');
    const causeText = causeSelect && causeSelect.selectedIndex >= 0 ? causeSelect.options[causeSelect.selectedIndex].text : 'Art. 161 Necesidades de la Empresa';
    const monto = window.resultadoActualMonto || '0';
    const recargo = window.resultadoRecargo30Monto || '0';
    const antiqText = document.getElementById('antiquityOutput') ? document.getElementById('antiquityOutput').textContent.trim() : '';
    
    const detalleLead = 'Causal: ' + causeText + (antiqText ? ' | Antigüedad: ' + antiqText : '') + ' | Finiquito: $' + monto + ' | Recargo 30%: $' + recargo + ' | Consentimiento privacidad: SI';
    
    fetch('/api/send-lead', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            nombre: nombre,
            correo: correo,
            telefono: telefono,
            monto_calculado: monto,
            tipo: 'Finiquito',
            fuente: 'Modal Express - Calculadora Finiquito (Art. 161)',
            detalle: detalleLead
        })
    }).then(function(response) {
        if (response.ok) {
            document.getElementById('form-modal-lead').classList.add('hidden');
            document.getElementById('modal-lead-success').classList.remove('hidden');
            
            if (typeof gtag === 'function') {
                gtag('event', 'generate_lead', {
                    event_category: 'lead',
                    event_label: 'Modal Express Finiquito Art 161',
                    value: parseInt(String(monto).replace(/[^\d]/g, ''), 10) || 0
                });
            }
        } else {
            throw new Error('Error al enviar solicitud');
        }
    }).catch(function(err) {
        alert('Hubo un problema al enviar tus datos. Por favor inténtalo nuevamente.');
        if (btn) {
            btn.disabled = false;
            btn.innerHTML = originalBtnText;
        }
    });
};
