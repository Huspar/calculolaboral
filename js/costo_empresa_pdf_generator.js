/**
 * Generador de Informe Ejecutivo de Contratación & Comparador de 3 Columnas (Chile 2026)
 * Desarrollado para Cálculo Laboral Chile (calculolaboral.cl)
 * Producto Digital: $4.990 CLP (Flow.cl)
 */

(function () {
    'use strict';

    // Compra: /api/checkout (producto 'informe') via window.CLCheckout; el desbloqueo vuelve firmado.

    // Utilidades de formato
    function formatCLP(amount) {
        if (isNaN(amount)) return '$0';
        return '$' + Math.round(amount).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
    }

    function getFolio() {
        var now = new Date();
        var y = now.getFullYear();
        var m = String(now.getMonth() + 1).padStart(2, '0');
        var d = String(now.getDate()).padStart(2, '0');
        var rand = Math.floor(1000 + Math.random() * 9000);
        return 'CL-INF-' + y + m + d + '-' + rand;
    }

    function getFechaFormateada() {
        var meses = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
        var d = new Date();
        return d.getDate() + ' de ' + meses[d.getMonth()] + ' de ' + d.getFullYear();
    }

    // Calcula los 3 escenarios en paralelo a partir de los datos ingresados
    function calcularTresModalidades(monto, modo, opciones) {
        var calc = window.CostoEmpresaCalculator;
        if (!calc) return null;

        // Opciones comunes
        var tasaMutual = opciones.tasaMutual || 0.0093;
        var asignaciones = opciones.asignaciones || 0;
        var tieneGratif = opciones.gratificacion !== false;

        // 1. Escenario INDEFINIDO
        var optsIndef = {
            tipoContrato: 'indefinido',
            tasaMutual: tasaMutual,
            gratificacion: tieneGratif,
            gratificacionAdicional: opciones.gratificacionAdicional || false,
            asignaciones: asignaciones,
            incluirProvisiones: true
        };
        var resIndef = (modo === 'liquido') 
            ? calc.calcularDesdeLiquido(monto, optsIndef) 
            : calc.calcularDesdeBase(monto, optsIndef);

        // 2. Escenario PLAZO FIJO (AFC 3.0% empleador, $0 en provisión de años de servicio IAS)
        var optsPlazo = {
            tipoContrato: 'plazo',
            tasaMutual: tasaMutual,
            gratificacion: tieneGratif,
            gratificacionAdicional: opciones.gratificacionAdicional || false,
            asignaciones: asignaciones,
            incluirProvisiones: true // Provisión vacaciones sí corre, IAS es $0 en la calculadora
        };
        var resPlazo = (modo === 'liquido') 
            ? calc.calcularDesdeLiquido(monto, optsPlazo) 
            : calc.calcularDesdeBase(monto, optsPlazo);

        // 3. Escenario HONORARIOS (Prestación de Servicios)
        // El monto acordado es el líquido en bolsillo o bruto
        // Tasa retención SII vigente en 2026: 14.5%
        // Ley 21.133: 14,5% (2025), 15,25% (2026), 16% (2027), 17% desde 2028 (SII, boletas de honorarios)
        var TASAS_RETENCION = { 2025: 0.145, 2026: 0.1525, 2027: 0.16, 2028: 0.17 };
        var anioRet = Math.min(Math.max(new Date().getFullYear(), 2025), 2028);
        var retencionTasa = TASAS_RETENCION[anioRet];
        var honorarioLiquido = resIndef.sueldoLiquido;
        var honorarioBruto = Math.round(honorarioLiquido / (1 - retencionTasa));
        var retencionPesos = honorarioBruto - honorarioLiquido;

        var resHonorarios = {
            montoBruto: honorarioBruto,
            retencionTasa: retencionTasa,
            retencionSII: retencionPesos,
            montoLiquido: honorarioLiquido,
            costoEmpresaMensual: honorarioBruto, // La empresa solo desembolsa el bruto (líquido + retención F29)
            costoEmpresaAnual: honorarioBruto * 12,
            leyesPatronales: 0,
            provisiones: 0,
            factorMultiplicador: (honorarioBruto / honorarioLiquido)
        };

        return {
            indefinido: resIndef,
            plazo: resPlazo,
            honorarios: resHonorarios,
            modo: modo,
            montoIngresado: monto,
            cargo: opciones.cargo || 'Cargo / Puesto Presupuestado',
            folio: getFolio(),
            fecha: getFechaFormateada()
        };
    }

    // Estilos CSS incrustados para renderizado nítido y A4 print
    function getEstilosInforme() {
        return `
        <style>${window.CLPrint ? CLPrint.css() : ''}</style>
        <style>
            @media print {
                @page {
                    size: A4 portrait;
                    margin: 10mm 12mm;
                }
                /* Una sola hoja: espaciado compacto y escala leve solo en papel */
                .informe-a4-page { zoom: 0.9; }
                .informe-a4-page .my-4 { margin-top: 7px !important; margin-bottom: 7px !important; }
                .informe-a4-page .clr-head { margin-bottom: 8px !important; padding-bottom: 7px !important; }
                .resumen-negociacion-grid { margin: 8px 0 !important; padding: 7px 10px !important; }
                .tabla-comparativa th { padding-top: 6px !important; padding-bottom: 6px !important; }
                .tabla-comparativa td { padding-top: 4px !important; padding-bottom: 4px !important; }
                .box-alerta-riesgo { padding: 9px 12px !important; }
                .desglose-contable-grid > div { padding: 8px 10px !important; }
                .informe-footer { margin-top: 8px !important; padding-top: 6px !important; }
                body {
                    margin: 0;
                    padding: 0;
                    background: #ffffff !important;
                    font-family: 'Geist', system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif !important;
                    -webkit-print-color-adjust: exact !important;
                    print-color-adjust: exact !important;
                }
                .no-print {
                    display: none !important;
                }
                .informe-a4-page {
                    box-shadow: none !important;
                    border: none !important;
                    padding: 0 !important;
                    max-width: 100% !important;
                    width: 100% !important;
                    overflow: visible !important;
                }
            }

            .informe-a4-page {
                background: #ffffff;
                max-width: 820px;
                width: 100%;
                min-width: 0;
                margin: 0 auto;
                padding: 28px 32px;
                border: 1px solid #e2e8f0;
                border-radius: 16px;
                box-shadow: 0 10px 25px -5px rgba(0, 0, 0, 0.05), 0 8px 10px -6px rgba(0, 0, 0, 0.02);
                font-family: 'Geist', system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
                position: relative;
                color: #0f172a;
                box-sizing: border-box;
                overflow: hidden;
            }

            .bloqueado-informe { display:inline-block; font-family: inherit; font-size: 10px; font-weight: 600; color: #475569; background: #f1f5f9; border: 1px solid #e2e8f0; border-radius: 6px; padding: 2px 6px; white-space: nowrap; }
            .aviso-bloqueado-informe { padding: 10px 12px; border: 1px dashed #94a3b8; border-radius: 12px; background: #f8fafc; color: #334155; font-size: 11px; line-height: 1.5; }
            .con-marca-agua {
                position: relative !important;
                overflow: hidden !important;
                background-image: repeating-linear-gradient(-35deg, rgba(225, 29, 72, 0.08), rgba(225, 29, 72, 0.08) 60px, transparent 60px, transparent 120px) !important;
                user-select: none !important;
                -webkit-user-select: none !important;
            }

            .watermark-badge {
                position: absolute;
                top: 40%;
                left: 50%;
                transform: translate(-50%, -50%) rotate(-25deg);
                font-size: 26px;
                font-weight: 900;
                color: rgba(225, 29, 72, 0.14);
                border: 4px dashed rgba(225, 29, 72, 0.25);
                padding: 14px 32px;
                border-radius: 12px;
                text-transform: uppercase;
                letter-spacing: 2px;
                pointer-events: none;
                user-select: none;
                z-index: 40;
                white-space: nowrap;
            }

            .logo-box {
                width: 34px;
                height: 34px;
                border-radius: 8px;
                background-color: #0F5E4F !important;
                display: flex;
                align-items: center;
                justify-content: center;
                box-shadow: 0 2px 8px rgba(15, 94, 79, 0.3);
            }

            .badge-dt-conforme {
                display: inline-block;
                background-color: #ecfdf5;
                color: #065f46;
                border: 1px solid #a7f3d0;
                font-size: 10px;
                font-weight: 800;
                padding: 3px 10px;
                border-radius: 9999px;
                text-transform: uppercase;
                letter-spacing: 0.5px;
            }

            .tabla-comparativa {
                width: 100%;
                border-collapse: separate;
                border-spacing: 0;
                font-size: 11px;
                border: 1px solid #cbd5e1;
                border-radius: 10px;
                overflow: hidden;
            }

            .tabla-comparativa th {
                background-color: #f8fafc;
                padding: 9px 12px;
                text-align: left;
                font-weight: 800;
                color: #0f172a;
                border-bottom: 2px solid #cbd5e1;
                border-right: 1px solid #e2e8f0;
                font-size: 10.5px;
            }

            .tabla-comparativa th:last-child {
                border-right: none;
            }

            .tabla-comparativa th.col-indef {
                background-color: #D6EBE4;
                color: #064A3E;
                border-bottom: 2px solid #0F5E4F;
            }

            .tabla-comparativa td {
                padding: 7px 12px;
                border-bottom: 1px solid #e2e8f0;
                border-right: 1px solid #f1f5f9;
                vertical-align: middle;
            }

            .tabla-comparativa td:last-child {
                border-right: none;
            }

            .tabla-comparativa tr:last-child td {
                border-bottom: none;
            }

            .tabla-comparativa tr.fila-destacada td {
                background-color: #f0fdf4;
                border-top: 2px solid #0F5E4F;
                border-bottom: 2px solid #0F5E4F;
            }

            .tabla-comparativa tr.fila-destacada td:nth-child(2) {
                background-color: #D6EBE4 !important;
            }

            .tag-riesgo {
                display: inline-block;
                padding: 2.5px 8px;
                border-radius: 6px;
                font-size: 9.5px;
                font-weight: 800;
                text-transform: uppercase;
                letter-spacing: 0.3px;
            }

            .tag-bajo {
                background-color: #dcfce7;
                color: #15803d;
                border: 1px solid #bbf7d0;
            }

            .tag-medio {
                background-color: #fef9c3;
                color: #854d0e;
                border: 1px solid #fde047;
            }

            .tag-alto {
                background-color: #fee2e2;
                color: #b91c1c;
                border: 1px solid #fca5a5;
            }

            .box-alerta-riesgo {
                background-color: #fff1f2;
                border: 1.5px solid #fecdd3;
                border-radius: 12px;
                padding: 12px 14px;
            }

            .badge-alerta {
                background-color: #e11d48;
                color: #ffffff;
                font-size: 9.5px;
                font-weight: 900;
                padding: 2.5px 7px;
                border-radius: 5px;
                letter-spacing: 0.5px;
                display: inline-block;
            }

            /* MARCAS DE AGUA NOTORIAS Y DISUASIVAS (ANTI-COPIA) */
            .watermark-informe-stamp {
                position: absolute !important;
                left: 50% !important;
                transform: translate(-50%, -50%) rotate(-25deg) !important;
                width: 90% !important;
                max-width: 600px !important;
                padding: 18px 24px !important;
                border: 4px dashed rgba(225, 29, 72, 0.80) !important;
                background-color: rgba(255, 255, 255, 0.95) !important;
                border-radius: 16px !important;
                text-align: center !important;
                box-shadow: 0 14px 45px rgba(225, 29, 72, 0.28) !important;
                pointer-events: none !important;
                user-select: none !important;
                z-index: 50 !important;
                box-sizing: border-box !important;
            }
            .stamp-pos-tabla {
                top: 38% !important;
            }
            .stamp-pos-desglose {
                top: 78% !important;
            }
            .stamp-head {
                font-size: 19px !important;
                font-weight: 900 !important;
                color: #e11d48 !important;
                letter-spacing: 1.2px !important;
                line-height: 1.2 !important;
                text-transform: uppercase !important;
            }
            .stamp-sub {
                font-size: 11.5px !important;
                font-weight: 800 !important;
                color: #9f1239 !important;
                margin-top: 5px !important;
                letter-spacing: 0.5px !important;
                text-transform: uppercase !important;
            }
            .stamp-foot {
                font-size: 9.5px !important;
                font-weight: 700 !important;
                color: #be123c !important;
                margin-top: 4px !important;
                text-transform: uppercase !important;
            }

            .tabla-comparativa-wrapper {
                width: 100%;
                max-width: 100%;
                min-width: 0;
                overflow-x: auto !important;
                -webkit-overflow-scrolling: touch;
                display: block;
                box-sizing: border-box;
            }

            .banner-borrador-alerta {
                background-color: #fff1f2;
                border: 1.5px solid #fecdd3;
                color: #be123c;
                padding: 7px 14px;
                border-radius: 10px;
                font-weight: 800;
                font-size: 11px;
                text-transform: uppercase;
                margin-bottom: 14px;
                display: flex;
                align-items: center;
                justify-content: space-between;
                letter-spacing: 0.5px;
                box-sizing: border-box;
                width: 100%;
                max-width: 100%;
            }

            /* ADAPTACIÓN MÓVIL ESTRICTA PARA PANTALLAS PEQUEÑAS (SMARTPHONES) */
            @media screen and (max-width: 640px) {
                .informe-a4-page {
                    padding: 12px 10px !important;
                    border-radius: 12px !important;
                    max-width: 100% !important;
                    width: 100% !important;
                    min-width: 0 !important;
                    box-sizing: border-box !important;
                    font-size: 10px !important;
                    overflow: hidden !important;
                }
                .banner-borrador-alerta {
                    flex-direction: column !important;
                    align-items: flex-start !important;
                    gap: 5px !important;
                    font-size: 9px !important;
                    padding: 6px 8px !important;
                    margin-bottom: 10px !important;
                }
                .informe-header-top {
                    flex-direction: column !important;
                    align-items: flex-start !important;
                    gap: 8px !important;
                }
                .informe-header-meta {
                    text-align: left !important;
                    width: 100% !important;
                    display: flex !important;
                    flex-wrap: wrap !important;
                    align-items: center !important;
                    justify-content: space-between !important;
                    gap: 4px !important;
                    padding-top: 6px !important;
                    border-top: 1px dashed #e2e8f0 !important;
                }
                .resumen-negociacion-grid {
                    grid-template-columns: repeat(2, minmax(0, 1fr)) !important;
                    gap: 6px !important;
                    padding: 8px !important;
                    margin-top: 8px !important;
                    margin-bottom: 8px !important;
                }
                .resumen-negociacion-grid > div {
                    background: #ffffff;
                    padding: 6px 7px;
                    border-radius: 8px;
                    border: 1px solid #e2e8f0;
                }
                .tabla-comparativa-wrapper {
                    width: 100% !important;
                    max-width: 100% !important;
                    min-width: 0 !important;
                    overflow-x: auto !important;
                    -webkit-overflow-scrolling: touch !important;
                    display: block !important;
                    box-sizing: border-box !important;
                    margin-left: 0 !important;
                    margin-right: 0 !important;
                    padding-bottom: 8px !important;
                    border-radius: 8px;
                }
                .tabla-comparativa {
                    min-width: 500px !important;
                    width: 500px !important;
                }
                .tabla-comparativa th, .tabla-comparativa td {
                    padding: 6px 7px !important;
                    font-size: 9.5px !important;
                }
                .tabla-comparativa th {
                    font-size: 9px !important;
                    padding: 7px 7px !important;
                }
                .box-alerta-riesgo {
                    padding: 9px 10px !important;
                    margin-top: 8px !important;
                    margin-bottom: 8px !important;
                }
                .alerta-riesgo-grid {
                    grid-template-columns: 1fr !important;
                    gap: 6px !important;
                }
                .alerta-riesgo-grid > div {
                    background: rgba(255, 255, 255, 0.7);
                    padding: 5px 8px;
                    border-radius: 6px;
                    border: 1px solid #fecdd3;
                }
                .desglose-contable-grid {
                    grid-template-columns: 1fr !important;
                    gap: 8px !important;
                }
                .siguiente-paso-flex {
                    flex-direction: column !important;
                    align-items: flex-start !important;
                    gap: 6px !important;
                }
                .siguiente-paso-flex > div:last-child {
                    text-align: left !important;
                    padding-left: 0 !important;
                    padding-top: 6px !important;
                    border-top: 1px dashed #ADD6C9 !important;
                    width: 100% !important;
                }
                .informe-footer-top {
                    flex-direction: column !important;
                    align-items: flex-start !important;
                    gap: 3px !important;
                }
                .watermark-informe-stamp {
                    width: 82% !important;
                    max-width: 280px !important;
                    padding: 7px 8px !important;
                    border-width: 1.5px !important;
                    transform: translate(-50%, -50%) rotate(-8deg) !important;
                    border-radius: 10px !important;
                    box-sizing: border-box !important;
                    box-shadow: 0 8px 25px rgba(225, 29, 72, 0.2) !important;
                }
                .stamp-pos-tabla {
                    top: 36% !important;
                }
                .stamp-pos-desglose {
                    top: 79% !important;
                }
                .stamp-head {
                    font-size: 10px !important;
                    letter-spacing: 0.2px !important;
                    line-height: 1.15 !important;
                }
                .stamp-sub {
                    font-size: 8px !important;
                    margin-top: 2px !important;
                    line-height: 1.15 !important;
                }
                .stamp-foot {
                    font-size: 6.5px !important;
                    margin-top: 2px !important;
                    line-height: 1.15 !important;
                }
            }
        </style>
        `;
    }

    // Plantilla HTML del Informe Ejecutivo A4
    function generarHTMLInforme(data, esVistaPrevia) {
        var ind = data.indefinido;
        var plz = data.plazo;
        var hon = data.honorarios;
        // En la vista previa solo se ve el contrato indefinido; plazo fijo, honorarios y el análisis de riesgo son lo que se paga
        var BLOQ = '<span class="bloqueado-informe"><span class="material-icons" style="font-size:11px;vertical-align:-1px">lock</span> En el informe</span>';
        function v(x) { return esVistaPrevia ? BLOQ : x; }

        var marcaAguaClase = esVistaPrevia ? 'con-marca-agua' : '';
        var estilos = getEstilosInforme();

        return estilos + `
        <div class="informe-a4-page ${marcaAguaClase}">
            ${esVistaPrevia ? `
            <div class="no-print banner-borrador-alerta">
                <span style="display: flex; align-items: center; gap: 5px;" class="leading-tight">
                    <span class="material-icons shrink-0" style="font-size: 14px;">lock</span>
                    <span>Borrador Protegido • Pro-Forma</span>
                </span>
                <span style="background-color: #fecdd3; color: #9f1239; padding: 2px 7px; border-radius: 5px; font-size: 8.5px; font-family: monospace;" class="shrink-0">No Válido Para Presentar</span>
            </div>
            <!-- Estampa 1 sobre la tabla comparativa -->
            <div class="watermark-informe-stamp stamp-pos-tabla">
                <div class="stamp-head">VISTA PREVIA NO VÁLIDA PARA PRESENTAR</div>
                <div class="stamp-sub">BORRADOR DE EVALUACIÓN PRO-FORMA • CÁLCULO LABORAL CHILE</div>
                <div class="stamp-foot">EL INFORME COMPLETO EN PDF CUESTA $4.990</div>
            </div>
            <!-- Estampa 2 sobre el desglose contable -->
            <div class="watermark-informe-stamp stamp-pos-desglose">
                <div class="stamp-head">VISTA PREVIA</div>
                <div class="stamp-sub">ESTIMACIÓN REFERENCIAL CON TUS DATOS</div>
                <div class="stamp-foot">DESCARGA LA VERSIÓN DEFINITIVA TRAS EL PAGO DE $4.990 CLP</div>
            </div>
            ` : ''}
            
            <!-- ENCABEZADO INFORME (identidad comun: js/print_brand.js) -->
            <div class="informe-header">
                ${window.CLPrint ? CLPrint.header({ doctype: 'Informe ejecutivo de contratación', date: data.fecha, folio: esVistaPrevia ? 'VISTA PREVIA' : data.folio }) : ''}
                <h1 class="clr-title">Informe Presupuesto Laboral &amp; Matriz 3 Vías</h1>
                <p class="clr-sub">Evaluación integral de costos reales, aportes patronales obligatorios, pasivos laborales ocultos y contingencias inspectivas DT para: <strong style="color:#111827">${data.cargo}</strong>.</p>
                <p class="clr-cite">Código del Trabajo · Ley 19.728 (AFC) · Ley 16.744 · Ley 21.561 · Fórmulas basadas en el Código del Trabajo (2026)</p>
            </div>

            <!-- FICHA RESUMEN DE NEGOCIACIÓN -->
            <div class="grid grid-cols-2 sm:grid-cols-4 gap-2 sm:gap-3 my-4 p-3 sm:p-3.5 bg-slate-50 border border-slate-200/90 rounded-xl text-xs resumen-negociacion-grid">
                <div>
                    <span class="block text-[9px] sm:text-[9.5px] font-bold text-slate-500 uppercase tracking-wider">Sueldo Acordado Líquido</span>
                    <span class="font-mono font-extrabold text-slate-900 text-sm block mt-0.5">${formatCLP(ind.sueldoLiquido)}</span>
                </div>
                <div>
                    <span class="block text-[9px] sm:text-[9.5px] font-bold text-slate-500 uppercase tracking-wider">Sueldo Base Mensual</span>
                    <span class="font-mono font-bold text-slate-800 text-sm block mt-0.5">${formatCLP(ind.sueldoBase)}</span>
                </div>
                <div>
                    <span class="block text-[9px] sm:text-[9.5px] font-bold text-slate-500 uppercase tracking-wider">Colación + Movilización</span>
                    <span class="font-mono font-semibold text-slate-700 text-sm block mt-0.5">${formatCLP(ind.asignacionesNoImponibles)}</span>
                </div>
                <div>
                    <span class="block text-[9px] sm:text-[9.5px] font-bold text-slate-500 uppercase tracking-wider">Tasa Mutual Estimada</span>
                    <span class="font-mono font-semibold text-slate-700 text-sm block mt-0.5">${(ind.costoMutual / (ind.totalImponible || 1) * 100).toFixed(2)}%</span>
                </div>
            </div>

            <!-- EL COMPARADOR ESTRATÉGICO DE 3 COLUMNAS -->
            <div class="my-4">
                <div class="flex items-center justify-between mb-2">
                    <h2 class="text-xs font-extrabold uppercase tracking-wider text-slate-900 flex items-center gap-2">
                        <span class="w-2.5 h-2.5 rounded-full bg-forest-500"></span>
                        Comparativa Estratégica de Contratación (3 Vías Posibles)
                    </h2>
                    <span class="text-[10px] text-slate-500 font-medium hidden sm:inline">Análisis financiero y laboral referencial</span>
                </div>

                <div class="sm:hidden flex items-center justify-between px-2.5 py-1 mb-2 bg-forest-50/90 border border-forest-200/80 rounded-lg text-[9.5px] text-forest-800 font-medium">
                    <span class="flex items-center gap-1">
                        <span class="material-icons text-xs text-forest-600">swipe</span>
                        <span>Desliza para comparar las 3 vías</span>
                    </span>
                    <span class="font-bold text-forest-600">3 columnas →</span>
                </div>

                <div class="tabla-comparativa-wrapper">
                    <table class="tabla-comparativa">
                        <thead>
                            <tr>
                                <th style="width: 28%;">Criterio de Decisión</th>
                                <th class="col-indef" style="width: 24%;">1. Contrato Indefinido (Estándar)</th>
                                <th class="col-plazo" style="width: 24%;">2. Contrato a Plazo Fijo</th>
                                <th class="col-hon" style="width: 24%;">3. Boleta de Honorarios</th>
                            </tr>
                        </thead>
                        <tbody>
                            <tr>
                                <td class="font-semibold text-slate-700">Líquido que recibe el colaborador</td>
                                <td class="font-mono font-bold text-slate-900 bg-forest-50/50">${formatCLP(ind.sueldoLiquido)}</td>
                                <td class="font-mono font-bold text-slate-900">${v(`${formatCLP(plz.sueldoLiquido)}`)}</td>
                                <td class="font-mono font-bold text-slate-900">${v(`${formatCLP(hon.montoLiquido)}`)}</td>
                            </tr>
                            <tr>
                                <td class="font-semibold text-slate-700">Total Imponible Bruto / Facturado</td>
                                <td class="font-mono text-slate-800 bg-forest-50/50">${formatCLP(ind.totalImponible)}</td>
                                <td class="font-mono text-slate-800">${v(`${formatCLP(plz.totalImponible)}`)}</td>
                                <td class="font-mono text-slate-800">${v(`${formatCLP(hon.montoBruto)} <span class="text-[9.5px] text-slate-500">(Ret. ${(hon.retencionTasa * 100).toLocaleString('es-CL')}%)</span>`)}</td>
                            </tr>
                            <tr>
                                <td class="font-semibold text-slate-700">Aportes Patronales (cotización adicional, AFC, Mutual)</td>
                                <td class="font-mono font-semibold text-emerald-700 bg-forest-50/50">+${formatCLP(ind.totalAportesPatronales)}</td>
                                <td class="font-mono font-semibold text-emerald-700">${v(`+${formatCLP(plz.totalAportesPatronales)} <span class="text-[9px] text-slate-400 block">(AFC 3,0%)</span>`)}</td>
                                <td class="font-mono text-slate-400">${v(`$0 aparente`)}</td>
                            </tr>
                            <tr>
                                <td class="font-semibold text-slate-700">Reserva Pasivos (Vacaciones + Finiquito)</td>
                                <td class="font-mono font-semibold text-amber-700 bg-forest-50/50">+${formatCLP(ind.totalProvisiones)} <span class="text-[9px] text-amber-700 block">(Vac. + IAS 8,33%)</span></td>
                                <td class="font-mono font-semibold text-amber-700">${v(`+${formatCLP(plz.totalProvisiones)} <span class="text-[9px] text-slate-400 block">(Solo Vacaciones)</span>`)}</td>
                                <td class="font-mono text-slate-400">${v(`$0 aparente`)}</td>
                            </tr>
                            <tr class="fila-destacada">
                                <td class="font-black text-slate-900 text-xs">COSTO REAL MENSUAL EMPRESA</td>
                                <td class="font-mono font-black text-forest-800 text-base">${formatCLP(ind.costoEmpresaTotal)}</td>
                                <td class="font-mono font-black text-slate-900 text-sm">${v(`${formatCLP(plz.costoEmpresaTotal)}`)}</td>
                                <td class="font-mono font-bold text-slate-600 text-sm">${v(`${formatCLP(hon.costoEmpresaMensual)}*`)}</td>
                            </tr>
                            <tr>
                                <td class="font-semibold text-slate-700">Presupuesto Anual Consolidado (12m)</td>
                                <td class="font-mono font-bold text-slate-900 bg-forest-50/50">${formatCLP(ind.costoEmpresaAnual)}</td>
                                <td class="font-mono font-bold text-slate-900">${v(`${formatCLP(plz.costoEmpresaAnual)}`)}</td>
                                <td class="font-mono text-slate-700">${v(`${formatCLP(hon.costoEmpresaAnual)}`)}</td>
                            </tr>
                            <tr>
                                <td class="font-semibold text-slate-700">Factor Multiplicador sobre Líquido</td>
                                <td class="font-mono font-bold text-forest-700 bg-forest-50/50">${ind.factorMultiplicador.toFixed(2)}x</td>
                                <td class="font-mono font-bold text-slate-700">${v(`${plz.factorMultiplicador.toFixed(2)}x`)}</td>
                                <td class="font-mono text-slate-600">${v(`${hon.factorMultiplicador.toFixed(2)}x`)}</td>
                            </tr>
                            <tr>
                                <td class="font-semibold text-slate-700">Semáforo de Riesgo Inspectivo DT</td>
                                <td class="bg-forest-50/50"><span class="tag-riesgo tag-bajo">BAJO (Estándar Legal)</span></td>
                                <td>${v(`<span class="tag-riesgo tag-medio">MEDIO (Máx 2 renovaciones)</span>`)}</td>
                                <td>${v(`<span class="tag-riesgo tag-alto">CRÍTICO (Riesgo Demanda)</span>`)}</td>
                            </tr>
                        </tbody>
                    </table>
                </div>
            </div>

            <!-- MATRIZ DE RIESGO: BOLETA DE HONORARIOS VS REALIDAD DT (solo en el informe pagado) -->
            ${esVistaPrevia ? `<div class="aviso-bloqueado-informe my-4"><span class="material-icons" style="font-size:14px;vertical-align:-2px">lock</span> El informe completo agrega las columnas de plazo fijo y honorarios, el semáforo de riesgo y qué pasa si una boleta de honorarios encubre un contrato de trabajo.</div>` : `
            <div class="box-alerta-riesgo my-4">
                <div class="flex items-start gap-3">
                    <span class="badge-alerta shrink-0">ALERTA LEGAL DT</span>
                    <div>
                        <h3 class="text-xs font-black text-rose-950">
                            Peligro de Contingencia Oculta por Prestación a Honorarios (Art. 7 y 8 Código del Trabajo)
                        </h3>
                        <p class="text-[11px] text-rose-900 leading-relaxed mt-1">
                            Si contratas a honorarios pero la persona <strong>cumple horario, tiene jefatura directa, correo corporativo o exclusividad</strong>, la Dirección del Trabajo y los Tribunales calificarán la relación como un <strong>contrato de trabajo encubierto</strong>.
                        </p>
                        <div class="grid grid-cols-1 sm:grid-cols-3 gap-2 sm:gap-2.5 mt-2.5 pt-2.5 border-t border-rose-200/90 text-[10px] text-rose-950 leading-snug alerta-riesgo-grid">
                            <div><strong>1. Pago Retroactivo:</strong> Todas las imposiciones adeudadas (AFP, Salud, AFC, Mutual) con reajustes e intereses acumulados.</div>
                            <div><strong>2. Ley Bustos (Art. 162):</strong> si al terminar la relación las cotizaciones no están pagadas, el despido no pone fin a la obligación de pagar remuneraciones hasta que se paguen.</div>
                            <div><strong>3. Multas de la Inspección del Trabajo:</strong> por no escriturar el contrato y no cotizar, según el tamaño de la empresa.</div>
                        </div>
                    </div>
                </div>
            </div>`}

            <!-- DESGLOSE CONTABLE ITEMIZADO (PARA CONTADOR Y SOCIOS) -->
            <div class="my-4">
                <h3 class="text-xs font-extrabold uppercase tracking-wider text-slate-900 mb-2">
                    Desglose Contable Itemizado (Contrato Indefinido - Moneda CLP)
                </h3>
                <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5 sm:gap-3 text-[11px] desglose-contable-grid">
                    <div class="p-3 bg-slate-50 border border-slate-200 rounded-xl space-y-1.5">
                        <span class="font-bold text-slate-900 block text-[10px] uppercase tracking-wider mb-1">Aportes Patronales Obligatorios (Costo Directo)</span>
                        <div class="flex justify-between text-slate-700"><span>Cotización adicional del empleador (3,5%, incluye SIS):</span><span class="font-mono font-semibold text-slate-900">${formatCLP(ind.costoSis)}</span></div>
                        <div class="flex justify-between text-slate-700"><span>Seguro Cesantía AFC Empleador (2,40%):</span><span class="font-mono font-semibold text-slate-900">${formatCLP(ind.costoAfcEmp)}</span></div>
                        <div class="flex justify-between text-slate-700"><span>Mutualidad y Ley SANNA (Ley 16.744):</span><span class="font-mono font-semibold text-slate-900">${formatCLP(ind.costoMutual)}</span></div>
                        <div class="flex justify-between pt-1.5 border-t border-slate-200 font-bold text-emerald-800"><span>Total Leyes Sociales Empresa:</span><span class="font-mono text-emerald-700">${formatCLP(ind.totalAportesPatronales)}</span></div>
                    </div>
                    <div class="p-3 bg-amber-50/50 border border-amber-200 rounded-xl space-y-1.5">
                        <span class="font-bold text-amber-900 block text-[10px] uppercase tracking-wider mb-1">Reserva Mensual de Pasivos Laborales (Provisiones)</span>
                        <div class="flex justify-between text-slate-700"><span>Provisión Vacaciones Legales (4,17% mensual):</span><span class="font-mono font-semibold text-slate-900">${formatCLP(ind.provVacaciones)}</span></div>
                        <div class="flex justify-between text-slate-700"><span>Provisión Indemnización Años Servicio (8,33%):</span><span class="font-mono font-semibold text-slate-900">${formatCLP(ind.provIas)}</span></div>
                        <div class="flex justify-between pt-1.5 border-t border-amber-200 font-bold text-amber-950"><span>Total Reserva Mensual de Caja:</span><span class="font-mono text-amber-900">${formatCLP(ind.totalProvisiones)}</span></div>
                    </div>
                </div>
            </div>

            <!-- HOJA DE RUTA Y SIGUIENTE PASO -->
            <div class="p-3 sm:p-3.5 bg-forest-50 border border-forest-200 rounded-xl my-4 text-xs">
                <div class="flex items-center justify-between siguiente-paso-flex">
                    <div>
                        <span class="font-extrabold text-forest-950 block text-xs">Siguiente paso: escriturar el contrato</span>
                        <p class="text-[11px] text-forest-900 mt-0.5 max-w-lg">
                            El Código del Trabajo otorga un plazo improrrogable de <strong>15 días</strong> desde la incorporación para firmar el contrato (o 5 días si dura menos de 30 días).
                        </p>
                    </div>
                    <div class="text-right shrink-0 pl-3">
                        <span class="text-[10px] text-slate-500 block">Para escriturarlo:</span>
                        <span class="text-xs font-bold text-forest-700">Contrato de trabajo a la medida ($12.990)</span>
                    </div>
                </div>
            </div>

            <!-- PIE DE PÁGINA Y DISCLAIMER -->
            <div class="informe-footer mt-5 pt-3 border-t border-slate-200 text-[9.5px] text-slate-500 leading-relaxed">
                <div class="flex justify-between items-center mb-1 font-medium text-slate-600 informe-footer-top">
                    <span>Cálculo Laboral Chile • calculolaboral.cl • Inteligencia Laboral para Empleadores y Pymes</span>
                    <span>Página 1 de 1 • Documento Confidencial</span>
                </div>
                <p>
                    <strong>Aviso Legal y Estimación Referencial:</strong> Informe pro-forma emitido conforme al Código del Trabajo de Chile, Ley 19.728 (AFC), Ley 16.744 (Accidentes y Enfermedades Profesionales), Ley 21.561 (40 Horas / 42h en 2026) y normativas de la Superintendencia de Seguridad Social (SUSESO) y Previred vigentes al año 2026. Esta estimación es de carácter referencial y presupuestario. Se recomienda validar la tasa de riesgo específica con su respectivo organismo administrador mutual (ACHS, Mutual CChC, IST o ISL).
                </p>
            </div>
        </div>
        `;
    }

    // Modal interactivo de Vista Previa In-Page (Anti-copia, interactivo y con scroll garantizado)
    function mostrarModalPreviewInforme(data) {
        var prevModal = document.getElementById('modal-preview-informe-container');
        if (prevModal) {
            prevModal.remove();
        }

        var contenidoHTML = generarHTMLInforme(data, true);

        // 1. Bloqueo 100% infranqueable del scroll del fondo (HTML + BODY)
        document.documentElement.style.overflow = 'hidden';
        document.body.style.overflow = 'hidden';
        document.body.style.touchAction = 'none';

        // 2. Contenedor exterior FIXED INSET-0
        var modal = document.createElement('div');
        modal.id = 'modal-preview-informe-container';
        modal.className = 'fixed inset-0 z-[100000] bg-slate-950/85 backdrop-blur-sm flex items-center justify-center p-1 sm:p-4 no-print';
        modal.style.boxSizing = 'border-box';
        modal.innerHTML = `
            <!-- Botón flotante de cierre universal siempre fijo en pantalla (solo desktop/tablet para no chocar en móvil) -->
            <button type="button" id="btn-floating-close" class="hidden sm:flex fixed top-3 right-3 sm:top-5 sm:right-5 z-[100002] w-11 h-11 rounded-full bg-slate-900/95 hover:bg-rose-600 text-white items-center justify-center shadow-2xl transition-all cursor-pointer border-2 border-white/30 active:scale-95" title="Cerrar vista previa (Esc)">
                <span class="material-icons text-2xl">close</span>
            </button>

            <!-- Tarjeta del documento con altura estricta y estructura Flex Column -->
            <div id="modal-card-inner" class="bg-slate-100 rounded-xl sm:rounded-2xl max-w-4xl w-full shadow-2xl border border-slate-300 relative flex flex-col overflow-hidden min-w-0" style="display: flex; flex-direction: column; height: 96vh; max-height: 96vh; min-width: 0; width: 100%; box-sizing: border-box;">
                
                <!-- Barra superior fija (Header siempre visible, no encogible) -->
                <div class="bg-white border-b border-slate-200 px-2.5 sm:px-4 py-2 sm:py-3 flex items-center justify-between gap-1.5 sm:gap-3 shadow-xs flex-shrink-0 z-30" style="flex-shrink: 0; min-width: 0; width: 100%; box-sizing: border-box;">
                    <div class="flex items-center gap-1.5 sm:gap-2 min-w-0">
                        <span class="w-7 h-7 sm:w-8 sm:h-8 rounded-lg bg-rose-100 text-rose-600 flex items-center justify-center shrink-0">
                            <span class="material-icons text-base sm:text-lg">lock</span>
                        </span>
                        <div class="min-w-0">
                            <div class="text-[11px] sm:text-xs font-bold text-slate-900 flex items-center gap-1 sm:gap-1.5">
                                <span class="truncate">Borrador</span>
                                <span class="bg-rose-100 text-rose-700 text-[8px] sm:text-[9px] font-mono px-1 py-0.2 rounded font-bold uppercase shrink-0">Pro-Forma</span>
                            </div>
                            <div class="text-[10px] sm:text-[11px] text-slate-500 truncate hidden sm:block">
                                Vista previa con marcas de agua. El informe completo se descarga limpio en PDF sin sellos.
                            </div>
                        </div>
                    </div>
                    <div class="flex items-center gap-1.5 sm:gap-2 shrink-0">
                        <button type="button" onclick="(window.opener && window.opener.CostoEmpresaPDF ? (window.opener.focus(), window.opener.CostoEmpresaPDF.comprarInforme(), window.close()) : window.CostoEmpresaPDF.comprarInforme())" class="py-1.5 sm:py-2 px-2 sm:px-4 bg-emerald-600 hover:bg-emerald-700 font-bold text-[11px] sm:text-xs rounded-lg sm:rounded-xl shadow-md shadow-emerald-600/20 active:scale-95 transition-all text-center flex items-center gap-1 sm:gap-1.5 cursor-pointer no-underline !text-white shrink-0" style="color: #ffffff !important;">
                            <span class="material-icons text-xs">download</span>
                            <span class="hidden sm:inline">Descargar Informe en PDF ($4.990)</span>
                            <span class="sm:hidden">Descargar ($4.990)</span>
                        </button>
                        <button type="button" id="btn-cerrar-preview-modal" class="w-7 h-7 sm:w-8 sm:h-8 rounded-lg bg-slate-100 hover:bg-rose-100 hover:text-rose-600 text-slate-700 flex items-center justify-center cursor-pointer transition-colors shrink-0" title="Cerrar vista previa">
                            <span class="material-icons text-xs sm:text-sm">close</span>
                        </button>
                    </div>
                </div>

                <!-- Contenedor con Scroll garantizado (flex-1 + min-h-0 + overflow-y-auto + display: block) -->
                <div id="scroll-container-preview" class="flex-1 min-h-0 min-w-0 w-full overflow-y-auto overflow-x-hidden p-1.5 sm:p-6 bg-slate-200/70 block" style="flex: 1 1 0%; min-height: 0; min-width: 0; width: 100%; overflow-y: auto; overflow-x: hidden; -webkit-overflow-scrolling: touch; overscroll-behavior: contain; box-sizing: border-box;" oncontextmenu="return false;">
                    <div class="w-full max-w-[820px] mx-auto min-w-0 pb-6" style="min-width: 0; max-width: 100%; box-sizing: border-box; user-select: none !important; -webkit-user-select: none !important;">
                        ${contenidoHTML}
                    </div>
                </div>

                <!-- Barra inferior fija (Footer siempre visible, no encogible) -->
                <div class="bg-white border-t border-slate-200 px-2.5 sm:px-4 py-2 sm:py-2.5 flex items-center justify-between gap-1.5 sm:gap-3 shadow-md flex-shrink-0 z-30" style="flex-shrink: 0; min-width: 0; width: 100%; box-sizing: border-box;">
                    <span class="text-[11px] text-slate-500 font-medium hidden sm:inline">
                        Borrador no válido para presentar • Desplaza para ver todo el informe ↓
                    </span>
                    <span class="text-[10px] text-slate-500 font-medium sm:hidden truncate">
                        Borrador referencial
                    </span>
                    <div class="flex items-center gap-1.5 sm:gap-2 ml-auto shrink-0">
                        <button type="button" id="btn-cerrar-preview-bottom" class="px-2.5 sm:px-3.5 py-1 sm:py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold text-[11px] sm:text-xs rounded-lg cursor-pointer shrink-0">
                            Cerrar
                        </button>
                        <button type="button" onclick="(window.opener && window.opener.CostoEmpresaPDF ? (window.opener.focus(), window.opener.CostoEmpresaPDF.comprarInforme(), window.close()) : window.CostoEmpresaPDF.comprarInforme())" class="px-2.5 sm:px-3.5 py-1 sm:py-1.5 bg-forest-600 hover:bg-forest-700 font-bold text-[11px] sm:text-xs rounded-lg shadow-sm text-white flex items-center gap-1 cursor-pointer no-underline !text-white shrink-0" style="color:#fff!important;">
                            <span class="hidden sm:inline">Comprar Informe ($4.990)</span>
                            <span class="sm:hidden">Comprar ($4.990)</span>
                        </button>
                    </div>
                </div>
            </div>
        `;
        document.body.appendChild(modal);

        var scrollContainer = document.getElementById('scroll-container-preview');

        function cerrarModal() {
            modal.remove();
            document.documentElement.style.overflow = '';
            document.body.style.overflow = '';
            document.body.style.touchAction = '';
            document.removeEventListener('keydown', handleKey);
        }

        function handleKey(e) {
            if (e.key === 'Escape') {
                cerrarModal();
                return;
            }
            if (scrollContainer) {
                if (e.key === 'ArrowDown' || e.key === 'PageDown') {
                    scrollContainer.scrollTop += 120;
                    e.preventDefault();
                } else if (e.key === 'ArrowUp' || e.key === 'PageUp') {
                    scrollContainer.scrollTop -= 120;
                    e.preventDefault();
                }
            }
        }

        document.getElementById('btn-floating-close').addEventListener('click', cerrarModal);
        document.getElementById('btn-cerrar-preview-modal').addEventListener('click', cerrarModal);
        document.getElementById('btn-cerrar-preview-bottom').addEventListener('click', cerrarModal);
        document.addEventListener('keydown', handleKey);

        // Clic en el fondo para cerrar
        modal.addEventListener('click', function(e) {
            if (e.target === modal) cerrarModal();
        });

        // Enrutar activamente cualquier giro de la rueda del ratón directo al scrollContainer
        modal.addEventListener('wheel', function(e) {
            if (scrollContainer) {
                var delta = e.deltaY * (e.deltaMode === 1 ? 25 : 1);
                scrollContainer.scrollTop += delta;
            }
            e.preventDefault();
            e.stopPropagation();
        }, { passive: false });
    }

    // Dispara la impresión / guardado en PDF nativo de alta resolución
    function imprimirInforme(data, esVistaPrevia) {
        var contenidoHTML = generarHTMLInforme(data, esVistaPrevia);
        var estilos = getEstilosInforme();

        var ventanaImpresion = window.open('', '_blank', 'width=900,height=800');
        if (!ventanaImpresion) {
            alert('Por favor, permite abrir ventanas emergentes para visualizar y descargar tu Informe Ejecutivo en PDF.');
            return;
        }

        ventanaImpresion.document.open();
        ventanaImpresion.document.write(`
            <!DOCTYPE html>
            <html lang="es">
            <head>
                <meta charset="UTF-8">
                <title>Informe_Ejecutivo_Contratacion_${data.folio}</title>
                <base href="${window.location.origin}/">
                <link rel="stylesheet" href="${window.location.origin}/assets/css/style.css?v=3.1.0">
                <link href="https://fonts.googleapis.com/css2?family=Geist+Mono:wght@400;600;700&family=Geist:wght@400;500;600;700;800;900&display=swap" rel="stylesheet">
                <link href="https://fonts.googleapis.com/icon?family=Material+Icons" rel="stylesheet">
                <script src="${window.location.origin}/js/checkout_consent.js?v=1.1.0" defer></script>
                ${estilos}
            </head>
            <body class="bg-slate-100 py-6">
                <div class="no-print text-center mb-4 max-w-[800px] mx-auto flex items-center justify-between px-4">
                    <span class="text-xs text-slate-600 font-medium">Informe generado con éxito para <strong>${data.cargo}</strong></span>
                    <div class="flex gap-2">
                        ${!esVistaPrevia ? `
                        <button onclick="window.print()" class="px-4 py-2 bg-forest-600 hover:bg-forest-700 text-white font-bold text-xs rounded-lg shadow-sm cursor-pointer !text-white" style="color:#fff!important;">
                            Guardar como PDF / Imprimir
                        </button>
                        ` : `
                        <button type="button" onclick="(window.opener && window.opener.CostoEmpresaPDF ? (window.opener.focus(), window.opener.CostoEmpresaPDF.comprarInforme(), window.close()) : window.CostoEmpresaPDF.comprarInforme())" class="px-4 py-2 bg-forest-800 hover:bg-forest-900 text-white font-bold text-xs rounded-lg shadow-sm cursor-pointer no-underline !text-white" style="color:#fff!important;">
                            Descargar Informe Completo ($4.990)
                        </button>
                        `}
                        <button onclick="window.close()" class="px-3 py-2 bg-slate-200 hover:bg-slate-300 text-slate-700 font-semibold text-xs rounded-lg cursor-pointer">
                            Cerrar
                        </button>
                    </div>
                </div>
                ${contenidoHTML}
                <script>
                    window.onload = function() {
                        setTimeout(function() {
                            ${!esVistaPrevia ? 'window.print();' : ''}
                        }, 600);
                    };
                </script>
            </body>
            </html>
        `);
        ventanaImpresion.document.close();
    }

    // Inicialización y eventos DOM
    document.addEventListener('DOMContentLoaded', function () {
        var inputMonto = document.getElementById('input-monto-sueldo');
        var inputModo = document.getElementById('select-modo-calculo');
        var selectRiesgoMutual = document.getElementById('select-riesgo-mutual');
        var checkGratificacion = document.getElementById('check-gratificacion');
        var checkGratifAdicional = document.getElementById('check-gratif-adicional');
        var inputAsignaciones = document.getElementById('input-asignaciones');
        var inputCargo = document.getElementById('input-cargo-presupuestado');

        var btnComprarInforme = document.getElementById('btn-comprar-informe-pdf');
        var btnPreviewInforme = document.getElementById('btn-preview-informe-pdf');

        // Función para recopilar los datos actuales
        function getDatosActuales() {
            var calc = window.CostoEmpresaCalculator;
            var monto = calc ? calc.parseCLP(inputMonto.value) : 850000;
            var modo = inputModo ? inputModo.value : 'base';
            var tasaMutual = selectRiesgoMutual ? parseFloat(selectRiesgoMutual.value) : 0.0093;
            var asignaciones = (inputAsignaciones && calc) ? calc.parseCLP(inputAsignaciones.value) : 60000;
            var gratificacion = checkGratificacion ? checkGratificacion.checked : true;
            var gratificacionAdicional = checkGratifAdicional ? checkGratifAdicional.checked : false;
            var cargo = (inputCargo && inputCargo.value.trim()) ? inputCargo.value.trim() : 'Cargo / Puesto Presupuestado';

            return {
                monto: monto,
                modo: modo,
                opciones: {
                    tasaMutual: tasaMutual,
                    asignaciones: asignaciones,
                    gratificacion: gratificacion,
                    gratificacionAdicional: gratificacionAdicional,
                    cargo: cargo
                }
            };
        }

        // 1. Botón COMPRAR INFORME ($4.990 Flow)
        if (btnComprarInforme) {
            btnComprarInforme.addEventListener('click', function (e) {
                comprarInforme();
            });
        }

        // Aviso de retracto (pide el correo), pago creado en el servidor y salida a Flow.
        // Guarda la simulacion para rearmar el informe al volver.
        function comprarInforme() {
            try {
                localStorage.setItem('simulacion_costo_empresa', JSON.stringify(getDatosActuales()));
            } catch (err) {}
            window.CLCheckout.buyKit('informe', {}, { askEmail: true });
        }
        window.CostoEmpresaPDF.comprarInforme = comprarInforme;

        // 2. Botón VISTA PREVIA GRATIS (Con Marca de Agua en Modal In-Page)
        if (btnPreviewInforme) {
            btnPreviewInforme.addEventListener('click', function (e) {
                e.preventDefault();
                var state = getDatosActuales();
                var matriz = calcularTresModalidades(state.monto, state.modo, state.opciones);
                if (matriz) {
                    mostrarModalPreviewInforme(matriz);
                }
            });
        }

        // Botón Crear Contrato a la Medida ($12.990)
        var linkContrato = document.getElementById('link-ir-generador-contrato');
        if (linkContrato) {
            linkContrato.addEventListener('click', function (e) {
                var state = getDatosActuales();
                try {
                    localStorage.setItem('simulacion_costo_empresa', JSON.stringify(state));
                } catch (err) {}
                var cargoParam = (state.opciones.cargo && state.opciones.cargo !== 'Cargo / Puesto Presupuestado') 
                    ? encodeURIComponent(state.opciones.cargo) 
                    : '';
                var baseParam = state.monto || '850000';
                linkContrato.href = 'generador-contrato-trabajo-chile?cargo=' + cargoParam + '&base=' + baseParam;
            });
        }

        // 3. RETORNO DESDE FLOW: el servidor firma el desbloqueo solo si el pago está confirmado
        var urlParams = new URLSearchParams(window.location.search);
        if (urlParams.get('p') === 'informe' && urlParams.has('sig') && window.CLCheckout) {
            window.CLCheckout.unlockFromUrl('informe').then(function (u) {
                if (!u) return;
                var stored = null;
                try {
                    stored = JSON.parse(localStorage.getItem('simulacion_costo_empresa'));
                } catch (err) {}
                var simData = stored || getDatosActuales();
                mostrarModalExito(calcularTresModalidades(simData.monto, simData.modo, simData.opciones));
            });
        } else if (urlParams.get('pago') === 'rechazado') {
            alert('El pago no se completó y no se hizo ningún cargo. Puedes intentarlo de nuevo.');
        }

        // 4. AUTO-APERTURA DE VISTA PREVIA (Query param ?preview=1)
        if (urlParams.get('preview') === '1' || urlParams.get('test') === 'preview') {
            setTimeout(function () {
                if (btnPreviewInforme) {
                    btnPreviewInforme.click();
                }
            }, 150);
        }

        function mostrarModalExito(matriz) {
            var modal = document.createElement('div');
            modal.className = 'fixed inset-0 bg-slate-900/70 z-50 flex items-center justify-center p-4 backdrop-blur-xs no-print';
            modal.innerHTML = `
                <div class="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl border border-slate-200 text-center animate-bounce-in">
                    <div class="w-14 h-14 bg-emerald-100 text-emerald-600 rounded-full flex items-center justify-center mx-auto mb-3 shadow-md shadow-emerald-500/20">
                        <span class="material-icons text-3xl">verified</span>
                    </div>
                    <span class="text-xs font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-3 py-0.5 rounded-full uppercase tracking-wider">
                        Pago Confirmado ($4.990 CLP)
                    </span>
                    <h2 class="text-lg font-black text-slate-900 mt-2">¡Tu Informe Ejecutivo está listo!</h2>
                    <p class="text-xs text-slate-600 mt-1 leading-relaxed">
                        Hemos procesado tu pago por Flow.cl exitosamente. Tu informe con la <strong>Comparativa de 3 Columnas y Matriz de Riesgo DT</strong> ya se encuentra preparado.
                    </p>
                    <div class="my-4 p-3 bg-slate-50 border border-slate-200 rounded-xl text-xs text-left space-y-1 font-mono">
                        <div class="flex justify-between text-slate-500"><span>Nº de Folio:</span><span class="font-bold text-slate-800">${matriz.folio}</span></div>
                        <div class="flex justify-between text-slate-500"><span>Puesto:</span><span class="font-bold text-slate-800">${matriz.cargo}</span></div>
                        <div class="flex justify-between text-slate-500"><span>Costo Indefinido:</span><span class="font-bold text-forest-700">${formatCLP(matriz.indefinido.costoEmpresaTotal)}</span></div>
                    </div>
                    <div class="space-y-2">
                        <button id="btn-descargar-ahora" class="w-full py-3 px-4 bg-forest-600 hover:bg-forest-700 font-bold text-xs text-white rounded-xl shadow-md transition-all flex items-center justify-center gap-1.5 cursor-pointer">
                            <span class="material-icons text-sm">download</span>
                            <span>Abrir / Descargar Informe PDF Limpio</span>
                        </button>
                        <button id="btn-cerrar-modal" class="w-full py-2 text-xs text-slate-500 hover:text-slate-700 font-medium cursor-pointer">
                            Continuar en la calculadora
                        </button>
                    </div>
                </div>
            `;
            document.body.appendChild(modal);

            document.getElementById('btn-descargar-ahora').addEventListener('click', function () {
                imprimirInforme(matriz, false); // false = limpio, sin marca de agua
            });

            document.getElementById('btn-cerrar-modal').addEventListener('click', function () {
                modal.remove();
            });
        }
    });

    // Exportar al objeto global
    window.CostoEmpresaPDF = {
        calcularTresModalidades: calcularTresModalidades,
        generarHTMLInforme: generarHTMLInforme,
        imprimirInforme: imprimirInforme,
        mostrarModalPreviewInforme: mostrarModalPreviewInforme,
    };
})();
