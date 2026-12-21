// Painel do caixa: pedidos, cardápio, relatório, QR Codes e ajustes
(function () {
  "use strict";
  const { $, $$, esc, dinheiro, toast, msgErro, hora } = window.U;
  const Api = window.Api;

  let config = { nome_loja: "Mamute Café", num_mesas: 6, aceitando_pedidos: true };
  let categorias = [];
  let itens = [];
  let pedidosHoje = [];
  let idsConhecidos = null; // null = primeira carga (não toca som)
  const conhecidosEdicao = new Map(); // pedido -> editado_em já visto
  const destacarEdicao = new Set();   // pedidos alterados pelo cliente há pouco
  let relatorioAtual = null;
  let desligarTempoReal = null;

  // ---------- Datas (horário de Brasília pelo relógio do computador) ----------
  function inicioDoDia(d) { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; }
  function somaDias(d, n) { const x = new Date(d); x.setDate(x.getDate() + n); return x; }
  function paraInputData(d) {
    const x = new Date(d);
    return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}`;
  }
  function deInputData(s) { const [a, m, d] = s.split("-").map(Number); return new Date(a, m - 1, d); }
  function minutosDesde(iso) { return Math.floor((Date.now() - new Date(iso).getTime()) / 60000); }

  // ---------- Som de novo pedido ----------
  let audio = null;
  function somAtivo() { return audio && audio.state === "running"; }
  function ativarSom() {
    try {
      audio = audio || new (window.AudioContext || window.webkitAudioContext)();
      audio.resume().then(atualizarBotaoSom);
    } catch (_) { /* navegador sem som */ }
  }
  function atualizarBotaoSom() {
    const b = $("#btn-som");
    b.hidden = somAtivo();
  }
  function tocar() {
    if (!somAtivo()) return;
    const notas = [880, 1175, 1568];
    notas.forEach((f, i) => {
      const o = audio.createOscillator();
      const g = audio.createGain();
      const t = audio.currentTime + i * 0.18;
      o.type = "sine";
      o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.4, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.35);
      o.connect(g).connect(audio.destination);
      o.start(t);
      o.stop(t + 0.4);
    });
  }
  let piscaTitulo = null;
  function avisarTitulo(n) {
    clearInterval(piscaTitulo);
    if (!n) { document.title = "Mamute Café - Caixa"; return; }
    let alterna = false;
    piscaTitulo = setInterval(() => {
      alterna = !alterna;
      document.title = alterna ? `🔔 ${n} pedido(s) novo(s)!` : "Mamute Café - Caixa";
    }, 1000);
  }

  // ---------- Login ----------
  async function iniciar() {
    U.avisoDemo();
    if (Api.modo === "demo") {
      $("#dica-demo").hidden = false;
      $("#btn-reset-demo").hidden = false;
    }
    let sessao = null;
    try {
      sessao = await Api.sessao();
      if (sessao && !(await Api.isAdmin())) { await Api.logout(); sessao = null; }
    } catch (e) { console.error(e); }
    if (sessao) abrirPainel(sessao);
    else $("#tela-login").hidden = false;
  }

  $("#form-login").addEventListener("submit", async (e) => {
    e.preventDefault();
    const btn = e.submitter || $("#form-login button");
    btn.disabled = true;
    ativarSom(); // o clique de entrar libera o som no navegador
    try {
      await Api.login($("#login-email").value.trim(), $("#login-senha").value);
      $("#tela-login").hidden = true;
      abrirPainel(await Api.sessao());
    } catch (err) {
      toast(msgErro(err), "erro");
    } finally {
      btn.disabled = false;
    }
  });

  async function abrirPainel(sessao) {
    $("#tela-painel").hidden = false;
    $("#usuario-email").textContent = sessao.email;
    atualizarBotaoSom();
    await Promise.all([carregarConfig(), carregarCardapio()]).catch((e) => toast(msgErro(e), "erro"));
    await carregarPedidos();
    desligarTempoReal = Api.onPedidos(() => agendarRecarga());
    // segurança extra caso o tempo real caia: confere a cada 20 s
    setInterval(carregarPedidos, 20000);
    // atualiza "há X min" a cada 30 s
    setInterval(desenharPedidos, 30000);
  }

  // ---------- Abas ----------
  function irPara(aba) {
    $$(".aba").forEach((b) => b.classList.toggle("ativa", b.dataset.aba === aba));
    $$(".painel").forEach((p) => { p.hidden = p.dataset.painel !== aba; });
    if (aba === "relatorio" && !relatorioAtual) periodo("hoje");
    if (aba === "qrcodes") desenharQr();
    if (aba === "ajustes") { preencherAjustes(); carregarUsuarios(); }
  }
  $$(".aba").forEach((b) => b.addEventListener("click", () => irPara(b.dataset.aba)));
  $("#btn-som").addEventListener("click", ativarSom);
  document.addEventListener("click", () => { if (audio && audio.state !== "running") ativarSom(); }, { once: true });

  // ---------- Pedidos ----------
  let recargaPendente = null;
  function agendarRecarga() {
    clearTimeout(recargaPendente);
    recargaPendente = setTimeout(carregarPedidos, 250);
  }

  async function carregarPedidos() {
    try {
      const desde = inicioDoDia(new Date()).toISOString();
      pedidosHoje = await Api.listPedidos(desde, null);
      $("#conexao").classList.remove("off");
      $("#conexao").title = "Conectado";
    } catch (e) {
      $("#conexao").classList.add("off");
      $("#conexao").title = "Sem conexão. Tentando novamente…";
      return;
    }
    const novos = [];
    const alterados = [];
    if (idsConhecidos) {
      for (const p of pedidosHoje) if (!idsConhecidos.has(p.id) && p.status === "recebido") novos.push(p.id);
      for (const p of pedidosHoje) {
        if (p.editado_em && p.editado_por === "cliente" && idsConhecidos.has(p.id) && conhecidosEdicao.get(p.id) !== p.editado_em) alterados.push(p);
      }
    }
    idsConhecidos = new Set(pedidosHoje.map((p) => p.id));
    for (const p of pedidosHoje) if (p.editado_em) conhecidosEdicao.set(p.id, p.editado_em);
    if (novos.length) {
      tocar();
      toast(novos.length === 1 ? "Novo pedido chegou!" : `${novos.length} novos pedidos!`);
    }
    if (alterados.length) {
      if (!novos.length) tocar();
      alterados.forEach((p) => destacarEdicao.add(p.id));
      setTimeout(() => { alterados.forEach((p) => destacarEdicao.delete(p.id)); }, 60000);
      toast(alterados.length === 1 ? `O cliente alterou o pedido #${alterados[0].numero}.` : `${alterados.length} pedidos foram alterados pelos clientes.`);
    }
    if (impressaoAutomatica()) {
      const imprimir = pedidosHoje.filter((p) => novos.includes(p.id) || alterados.includes(p));
      if (imprimir.length) imprimirCupom(imprimir, { cozinha: false });
    }
    desenharPedidos(new Set(novos));
    if (pg) pgRedesenhar();
  }

  const PROXIMO = {
    recebido: { status: "preparo", texto: "Iniciar preparo" },
    preparo: { status: "pronto", texto: "Pronto" },
    pronto: { status: "entregue", texto: "Entregue" },
  };
  // para corrigir quando a Beta avança o pedido errado
  const ANTERIOR = {
    preparo: { status: "recebido", nome: "Novos" },
    pronto: { status: "preparo", nome: "Em preparo" },
  };
  const NOME_ETAPA = { recebido: "Novos", preparo: "Em preparo", pronto: "Prontos" };

  // ---------- Pagamentos (cálculos) ----------
  const FORMAS = [
    { id: "pix", nome: "Pix", curto: "Pix" },
    { id: "debito", nome: "Débito", curto: "Débito" },
    { id: "credito", nome: "Crédito", curto: "Crédito" },
    { id: "dinheiro", nome: "Dinheiro", curto: "Dinheiro" },
    { id: "vr", nome: "Vale-Refeição", curto: "VR" },
    { id: "va", nome: "Vale-Alimentação", curto: "VA" },
  ];
  const forma = (id) => FORMAS.find((f) => f.id === id) || { id, nome: id, curto: id };
  const r2 = (v) => Math.round(Number(v) * 100) / 100;
  // aceita "12,50", "12.50", "R$ 1.234,50"
  function lerValor(txt) {
    const t = String(txt || "").replace(/\s|R\$/g, "");
    if (!t) return NaN;
    const n = Number(t.includes(",") ? t.replace(/\./g, "").replace(",", ".") : t);
    return Number.isFinite(n) ? r2(n) : NaN;
  }
  const valorInput = (v) => Number(v).toFixed(2).replace(".", ",");

  // pagamentos de um pedido: [{id, pagante, valor, modo, criado_em, pagamento_formas, pagamento_itens, parte}]
  function pagamentosDe(p) {
    return (p.pagamento_pedidos || []).filter((x) => x.pagamentos)
      .map((x) => ({ ...x.pagamentos, parte: Number(x.valor) }))
      .sort((a, b) => String(a.criado_em).localeCompare(String(b.criado_em)));
  }
  const valorPago = (p) => r2(pagamentosDe(p).reduce((s, g) => s + g.parte, 0));
  // pedido marcado como pago antes de existir o registro das formas
  const pagoSemForma = (p) => p.pago && valorPago(p) < Number(p.total) - 0.005;
  const faltaPagar = (p) => (p.pago ? 0 : r2(Math.max(0, Number(p.total) - valorPago(p))));
  // quanto do pedido foi pago em cada forma (pagamentos de vários pedidos são repartidos)
  function porFormaDoPedido(p) {
    const m = new Map();
    for (const g of pagamentosDe(p)) {
      const fr = Number(g.valor) ? g.parte / Number(g.valor) : 0;
      for (const f of g.pagamento_formas || []) m.set(f.forma, (m.get(f.forma) || 0) + Number(f.valor) * fr);
    }
    return m;
  }
  function formasTexto(p) {
    return [...porFormaDoPedido(p).keys()].map((f) => forma(f).curto).join(" + ");
  }
  function qtdPagaDoItem(p, itemId) {
    let q = 0;
    for (const g of pagamentosDe(p)) for (const x of g.pagamento_itens || []) if (x.pedido_item_id === itemId) q += x.quantidade;
    return q;
  }

  function textoLocal(p) {
    if (p.tipo === "mesa") return "Mesa " + p.mesa;
    if (p.tipo === "balcao") return "Balcão";
    return "Viagem";
  }
  function localHtml(p) {
    return `<span class="pedido-local ${p.tipo === "mesa" ? "" : p.tipo}">${textoLocal(p)}</span>`;
  }
  function pagoHtml(p) {
    if (p.status === "cancelado") return "";
    const pago = valorPago(p);
    let cls = "nao", txt = "Pagar";
    if (p.pago) {
      cls = "sim";
      const f = formasTexto(p);
      txt = "✓ Pago" + (f ? " · " + esc(f) : "");
    } else if (pago > 0) {
      cls = "parcial";
      txt = "Falta " + dinheiro(faltaPagar(p));
    }
    return `<button class="pago-btn ${cls}" data-pagar="${p.id}" title="Registrar ou ver pagamento">${txt}</button>`;
  }

  function cartaoPedido(p, destacar) {
    const min = minutosDesde(p.criado_em);
    const itensHtml = (p.pedido_itens || []).map((l) =>
      `<li><span class="q">${l.quantidade}×</span>${esc(l.nome)}${l.observacao ? `<span class="obs">${esc(l.observacao)}</span>` : ""}</li>`).join("");
    const prox = PROXIMO[p.status];
    const ant = ANTERIOR[p.status];
    return `
      <article class="pedido${destacar ? " novo" : ""}">
        <div class="pedido-topo">
          <span class="pedido-num">#${p.numero}</span>
          ${localHtml(p)}
        </div>
        <div class="pedido-cliente">${esc(p.cliente_nome)}</div>
        ${p.editado_em ? `<div class="pedido-alterado${destacarEdicao.has(p.id) ? " novo" : ""}">✏️ Alterado ${p.editado_por === "cliente" ? "pelo cliente " : ""}às ${hora(p.editado_em)}</div>` : ""}
        <div class="pedido-hora${min >= 15 && p.status !== "pronto" ? " atrasado" : ""}">${hora(p.criado_em)} · há ${min} min</div>
        <ul>${itensHtml}</ul>
        ${p.observacao ? `<div class="pedido-obs">📝 ${esc(p.observacao)}</div>` : ""}
        <div class="pedido-rodape">
          <strong>${dinheiro(p.total)}</strong>
          ${pagoHtml(p)}
        </div>
        <div class="pedido-rodape">
          <span class="pedido-botoes">
            <button class="btn pequeno claro" data-cancelar="${p.id}">Cancelar</button>
            <button class="btn pequeno claro" data-editar-pedido="${p.id}" title="Alterar itens, nome ou local">Alterar</button>
            <button class="btn pequeno claro" data-imprimir="${p.id}" title="Imprimir cupom" aria-label="Imprimir cupom">🖨</button>
          </span>
          <span class="pedido-botoes">
            ${ant ? `<button class="btn pequeno claro" data-status="${p.id}" data-para="${ant.status}" title="Voltar para ${ant.nome}" aria-label="Voltar para ${ant.nome}">← Voltar</button>` : ""}
            ${prox ? `<button class="btn pequeno" data-status="${p.id}" data-para="${prox.status}">${prox.texto} →</button>` : ""}
          </span>
        </div>
      </article>`;
  }

  function desenharPedidos(destaques) {
    destaques = destaques instanceof Set ? destaques : new Set();
    const por = (s) => pedidosHoje.filter((p) => p.status === s);
    for (const s of ["recebido", "preparo", "pronto"]) {
      const lista = por(s);
      $("#col-" + s).innerHTML = lista.map((p) => cartaoPedido(p, destaques.has(p.id))).join("");
      $("#n-" + s).textContent = lista.length ? `(${lista.length})` : "";
    }
    const nNovos = por("recebido").length;
    $("#cont-novos").hidden = !nNovos;
    $("#cont-novos").textContent = nNovos;
    avisarTitulo(nNovos);

    const fim = pedidosHoje.filter((p) => p.status === "entregue" || p.status === "cancelado")
      .sort((a, b) => new Date(b.atualizado_em) - new Date(a.atualizado_em));
    $("#lista-finalizados").innerHTML = fim.length ? `
      <div class="tabela-rolagem"><table class="tabela">
        <thead><tr><th>Nº</th><th>Hora</th><th>Cliente</th><th>Local</th><th>Itens</th><th class="num">Total</th><th>Situação</th><th>Pagamento</th><th></th></tr></thead>
        <tbody>${fim.map((p) => `
          <tr class="${p.status === "cancelado" ? "cancelado" : ""}">
            <td><strong>#${p.numero}</strong></td>
            <td>${hora(p.criado_em)}</td>
            <td>${esc(p.cliente_nome)}</td>
            <td>${textoLocal(p)}</td>
            <td>${(p.pedido_itens || []).map((l) => `${l.quantidade}× ${esc(l.nome)}`).join(", ")}</td>
            <td class="num">${dinheiro(p.total)}</td>
            <td>${p.status === "cancelado" ? "Cancelado" : "Entregue"}</td>
            <td>${p.status === "cancelado" ? "" : pagoHtml(p)}</td>
            <td style="white-space:nowrap"><button class="btn pequeno claro" data-imprimir="${p.id}" aria-label="Imprimir cupom">🖨</button> <button class="btn pequeno claro" data-reabrir="${p.id}">Reabrir</button></td>
          </tr>`).join("")}
        </tbody></table></div>`
      : `<p class="dica">Nenhum pedido finalizado hoje.</p>`;
  }

  async function mudarPedido(id, patch) {
    const p = pedidosHoje.find((x) => x.id === id);
    if (p) Object.assign(p, patch, { atualizado_em: new Date().toISOString() });
    desenharPedidos();
    try {
      await Api.atualizarPedido(id, patch);
    } catch (e) {
      toast(msgErro(e), "erro");
    }
    agendarRecarga();
  }

  document.addEventListener("click", (e) => {
    const st = e.target.closest("[data-status]");
    const pago = e.target.closest("[data-pagar]");
    const canc = e.target.closest("[data-cancelar]");
    const reab = e.target.closest("[data-reabrir]");
    const edp = e.target.closest("[data-editar-pedido]");
    const imp = e.target.closest("[data-imprimir]");
    if (edp) {
      const p = pedidosHoje.find((x) => x.id === Number(edp.dataset.editarPedido));
      if (p) carregarCardapio().catch(() => {}).then(() => abrirNovoPedido(p));
      return;
    }
    if (imp) {
      const p = pedidosHoje.find((x) => x.id === Number(imp.dataset.imprimir));
      if (p) imprimirCupom([p]);
      return;
    }
    if (st) {
      const id = Number(st.dataset.status);
      const p = pedidosHoje.find((x) => x.id === id);
      const voltando = p && ANTERIOR[p.status] && ANTERIOR[p.status].status === st.dataset.para;
      mudarPedido(id, { status: st.dataset.para });
      if (voltando) toast(`Pedido #${p.numero} voltou para ${NOME_ETAPA[st.dataset.para]}.`);
    } else if (pago) {
      abrirPagamento(Number(pago.dataset.pagar));
    } else if (canc) {
      const p = pedidosHoje.find((x) => x.id === Number(canc.dataset.cancelar));
      if (p && pagamentosDe(p).length) {
        toast(`O pedido #${p.numero} tem pagamento registrado. Estorne o pagamento antes de cancelar.`, "erro");
      } else if (p && confirm(`Cancelar o pedido #${p.numero} de ${p.cliente_nome}?`)) mudarPedido(p.id, { status: "cancelado" });
    } else if (reab) {
      mudarPedido(Number(reab.dataset.reabrir), { status: "pronto" });
    }
  });

  // ---------- Adicionar pedido pelo caixa ----------
  let np = []; // [{item_id, quantidade, observacao}]
  const npLinha = (id) => np.find((l) => l.item_id === id);
  function npPasso(id) {
    const l = npLinha(id);
    if (!l) return `<button type="button" class="btn pequeno" data-np-mais="${id}">Adicionar</button>`;
    return `<div class="passo"><button type="button" data-np-menos="${id}" aria-label="Diminuir">−</button><span>${l.quantidade}</span><button type="button" data-np-mais="${id}" aria-label="Aumentar">+</button></div>`;
  }
  function npDesenharItens() {
    const termo = $("#np-busca").value.trim().toLowerCase();
    const disp = itens.filter((i) => i.disponivel && (!termo || i.nome.toLowerCase().includes(termo)));
    const grupos = [...categorias, { id: null, nome: "Sem categoria" }]
      .map((c) => ({ c, lista: disp.filter((i) => (i.categoria_id || null) === c.id || (c.id === null && !categorias.some((k) => k.id === i.categoria_id))) }))
      .filter((g) => g.lista.length);
    $("#np-itens").innerHTML = grupos.length ? grupos.map((g) => `
      <div class="np-cat">${esc(g.c.nome)}</div>
      ${g.lista.map((i) => `<div class="np-item"><div>${esc(i.nome)}<br><small>${dinheiro(i.preco)}</small></div><span data-np-passo="${i.id}">${npPasso(i.id)}</span></div>`).join("")}`).join("")
      : `<p class="dica">Nenhum item encontrado.</p>`;
  }
  function npDesenharResumo() {
    let total = 0;
    $("#np-linhas").innerHTML = np.length ? np.map((l) => {
      const it = itens.find((i) => i.id === l.item_id);
      if (!it && !l.pedido_item_id) return "";
      // linha que já estava no pedido mantém o preço de quando foi pedida
      const preco = l.preco_unit != null ? Number(l.preco_unit) : Number(it.preco);
      const nome = l.nome || it.nome;
      total += preco * l.quantidade;
      return `<div class="np-linha"><div class="np-linha-topo"><span><strong>${l.quantidade}×</strong> ${esc(nome)}</span><span>${dinheiro(preco * l.quantidade)} ${npPasso(l.item_id)}</span></div>
        <input data-np-obs="${l.item_id}" maxlength="200" placeholder="Observação do item" value="${esc(l.observacao)}"></div>`;
    }).join("") : `<p class="dica">Escolha os itens na lista ao lado.</p>`;
    $("#np-total").textContent = dinheiro(total);
    $$("[data-np-passo]").forEach((el) => { el.innerHTML = npPasso(Number(el.dataset.npPasso)); });
  }
  function npAlterar(id, delta) {
    let l = npLinha(id);
    if (!l && delta > 0) { l = { item_id: id, quantidade: 0, observacao: "" }; np.push(l); }
    if (!l) return;
    l.quantidade = Math.min(50, l.quantidade + delta);
    if (l.quantidade <= 0) np = np.filter((x) => x !== l);
    npDesenharResumo();
  }
  let npEditando = null; // pedido sendo alterado (null = pedido novo)
  function abrirNovoPedido(pedido) {
    npEditando = pedido || null;
    np = [];
    if (pedido) {
      // junta linhas do mesmo item; item apagado do cardápio ganha um id negativo só para a tela
      for (const l of pedido.pedido_itens || []) {
        const chave = l.item_id || -l.id;
        const ja = np.find((x) => x.item_id === chave);
        if (ja) { ja.quantidade += l.quantidade; if (l.observacao) ja.observacao = [ja.observacao, l.observacao].filter(Boolean).join("; "); continue; }
        np.push({ item_id: chave, pedido_item_id: l.id, preco_unit: Number(l.preco_unit), nome: l.nome, quantidade: l.quantidade, observacao: l.observacao || "" });
      }
    }
    let opcoes = `<option value="balcao">Balcão</option><option value="viagem">Para viagem</option>`;
    for (let i = 1; i <= config.num_mesas; i++) opcoes += `<option value="mesa-${i}">Mesa ${i}</option>`;
    $("#np-local").innerHTML = opcoes;
    $("#np-local").value = pedido ? (pedido.tipo === "mesa" ? `mesa-${pedido.mesa}` : pedido.tipo) : "balcao";
    $("#np-nome").value = pedido ? pedido.cliente_nome : "";
    $("#np-obs").value = pedido ? pedido.observacao || "" : "";
    $("#np-pago").checked = false;
    $("#np-pago").closest("label").hidden = !!pedido;
    $("#titulo-pedido").textContent = pedido ? `Alterar pedido #${pedido.numero}` : "Adicionar pedido";
    $("#np-enviar").textContent = pedido ? "Salvar alterações" : "Lançar pedido";
    $("#np-busca").value = "";
    npDesenharItens();
    npDesenharResumo();
    $("#modal-pedido").hidden = false;
    $("#np-nome").focus();
  }
  function fecharNovoPedido() { $("#modal-pedido").hidden = true; }

  $("#btn-add-pedido").addEventListener("click", async () => {
    try { await carregarCardapio(); } catch (_) { /* usa o que já tem */ }
    abrirNovoPedido(null);
  });
  $("#np-busca").addEventListener("input", npDesenharItens);
  $("#modal-pedido").addEventListener("click", (e) => {
    const mais = e.target.closest("[data-np-mais]");
    const menos = e.target.closest("[data-np-menos]");
    if (mais) npAlterar(Number(mais.dataset.npMais), 1);
    else if (menos) npAlterar(Number(menos.dataset.npMenos), -1);
    else if (e.target.matches("[data-fechar]") || e.target.id === "modal-pedido") fecharNovoPedido();
  });
  $("#modal-pedido").addEventListener("input", (e) => {
    if (!e.target.matches("[data-np-obs]")) return;
    const l = npLinha(Number(e.target.dataset.npObs));
    if (l) l.observacao = e.target.value;
  });
  $("#form-pedido-caixa").addEventListener("submit", async (e) => {
    e.preventDefault();
    const nome = $("#np-nome").value.trim();
    if (!nome) { toast("Informe o nome do cliente.", "erro"); $("#np-nome").focus(); return; }
    if (!np.length) return toast("Adicione pelo menos um item.", "erro");
    const local = $("#np-local").value;
    const tipo = local.startsWith("mesa-") ? "mesa" : local;
    const mesa = tipo === "mesa" ? Number(local.slice(5)) : null;
    const btn = $("#np-enviar");
    btn.disabled = true;
    btn.textContent = npEditando ? "Salvando…" : "Lançando…";
    if (npEditando) {
      try {
        await Api.alterarPedidoCaixa({
          id: npEditando.id, cliente_nome: nome, tipo, mesa, observacao: $("#np-obs").value.trim(),
          itens: np.map((l) => ({
            pedido_item_id: l.pedido_item_id || null, item_id: l.item_id > 0 ? l.item_id : null,
            quantidade: l.quantidade, observacao: (l.observacao || "").trim(),
          })),
        });
        conhecidosEdicao.set(npEditando.id, "caixa"); // não avisa a própria alteração
        toast(`Pedido #${npEditando.numero} alterado.`);
        fecharNovoPedido();
        await carregarPedidos();
      } catch (err) {
        toast(msgErro(err), "erro");
      } finally {
        btn.disabled = false;
        btn.textContent = "Salvar alterações";
      }
      return;
    }
    try {
      const r = await Api.fazerPedido({
        cliente_nome: nome, tipo, mesa, observacao: $("#np-obs").value.trim(),
        itens: np.map((l) => ({ item_id: l.item_id, quantidade: l.quantidade, observacao: (l.observacao || "").trim() })),
      });
      const pagarAgora = $("#np-pago").checked;
      fecharNovoPedido();
      toast(`Pedido #${r.numero} lançado.`);
      if (idsConhecidos) idsConhecidos.add(r.pedido_id); // não toca o som para o próprio pedido
      await carregarPedidos();
      if (pagarAgora) abrirPagamento(r.pedido_id);
    } catch (err) {
      toast(msgErro(err), "erro");
    } finally {
      btn.disabled = false;
      btn.textContent = "Lançar pedido";
    }
  });

  // ---------- Pagamento (conta de um ou mais pedidos) ----------
  // pg = { base, ids:Set, verTodos, modo:'tudo'|'valor'|'itens', itens:Map(pedido_item_id -> qtd), forma1, forma2 }
  let pg = null;
  const normal = (t) => String(t || "").trim().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  const pedidoPorId = (id) => pedidosHoje.find((x) => x.id === id);
  const pgPedidos = () => [...pg.ids].map(pedidoPorId).filter(Boolean)
    .sort((a, b) => String(a.criado_em).localeCompare(String(b.criado_em)));
  const pgFalta = () => r2(pgPedidos().reduce((s, p) => s + faltaPagar(p), 0));
  // mesmo cliente ou mesma mesa (ex.: pediu mais coisas depois)
  function pgParecido(p, base) {
    if (base.tipo === "mesa" && p.tipo === "mesa" && p.mesa === base.mesa) return true;
    return normal(p.cliente_nome) === normal(base.cliente_nome);
  }

  function abrirPagamento(id) {
    const p = pedidoPorId(id);
    if (!p) return toast("Pedido não encontrado. Atualize a tela.", "erro");
    pg = { base: p.id, ids: new Set([p.id]), verTodos: false, modo: "tudo", itens: new Map(), forma1: null, forma2: null };
    $("#pg-valor").value = "";
    $("#pg-pessoas").value = "";
    $("#pg-pagante").value = "";
    $("#pg-duas").checked = false;
    $("#pg-valor1").value = "";
    $("#pg-recebido").value = "";
    $("#modal-pagar").hidden = false;
    pgRedesenhar();
    $("#modal-pagar .fechar").focus();
  }
  function fecharPagamento() {
    $("#modal-pagar").hidden = true;
    pg = null;
  }
  function pgLimparForm() {
    // na divisão por valor, o próximo da mesa já começa com o mesmo valor
    const seguirDividindo = pg.modo === "valor" && $("#pg-pessoas").value;
    pg.modo = seguirDividindo ? "valor" : "tudo";
    pg.itens = new Map();
    pg.forma1 = pg.forma2 = null;
    if (!seguirDividindo) { $("#pg-valor").value = ""; $("#pg-pessoas").value = ""; }
    $("#pg-pagante").value = "";
    $("#pg-duas").checked = false;
    $("#pg-valor1").value = "";
    $("#pg-recebido").value = "";
  }

  function pgRedesenhar() {
    if (!pg) return;
    const base = pedidoPorId(pg.base);
    if (!base) { fecharPagamento(); return; }
    // tira da conta pedidos que sumiram ou foram cancelados
    for (const id of [...pg.ids]) {
      const p = pedidoPorId(id);
      if (!p || (p.status === "cancelado" && id !== pg.base)) pg.ids.delete(id);
    }
    const lista = pgPedidos();
    $("#titulo-pagar").textContent = lista.length > 1
      ? `Conta de ${lista.length} pedidos`
      : `Pagamento do pedido #${base.numero}`;

    // pedidos que podem entrar na conta
    const abertos = pedidosHoje.filter((p) => p.status !== "cancelado" && !pg.ids.has(p.id) && faltaPagar(p) > 0);
    const sugeridos = abertos.filter((p) => pgParecido(p, base));
    const outros = abertos.filter((p) => !pgParecido(p, base));
    const linhaPedido = (p, marcado) => `
      <label class="pg-pedido">
        <input type="checkbox" data-pg-pedido="${p.id}" ${marcado ? "checked" : ""} ${p.id === pg.base ? "disabled" : ""}>
        <span><strong>#${p.numero}</strong> · ${esc(p.cliente_nome)} · ${textoLocal(p)}
          <span class="dica">${hora(p.criado_em)} · ${(p.pedido_itens || []).map((l) => `${l.quantidade}× ${esc(l.nome)}`).join(", ")}</span></span>
        <span class="pg-falta">${dinheiro(p.total)}${faltaPagar(p) > 0 && faltaPagar(p) < Number(p.total) ? `<span class="dica">falta ${dinheiro(faltaPagar(p))}</span>` : ""}${p.pago ? `<span class="dica">pago</span>` : ""}</span>
      </label>`;
    let html = lista.map((p) => linhaPedido(p, true)).join("");
    if (sugeridos.length) {
      html += `<p class="dica" style="margin:.6rem 0 .3rem">Outros pedidos em aberto ${base.tipo === "mesa" ? `da Mesa ${base.mesa} ou ` : ""}de ${esc(base.cliente_nome)}. Marque para pagar junto:</p>`;
      html += sugeridos.map((p) => linhaPedido(p, false)).join("");
    }
    if (outros.length) {
      html += pg.verTodos
        ? `<p class="dica" style="margin:.6rem 0 .3rem">Outros pedidos em aberto hoje:</p>` + outros.map((p) => linhaPedido(p, false)).join("")
        : `<button type="button" class="pg-outros" data-pg-ver-todos>Juntar com outro pedido em aberto (${outros.length})</button>`;
    }
    $("#pg-pedidos").innerHTML = html;

    // resumo
    const total = r2(lista.reduce((s, p) => s + Number(p.total), 0));
    const falta = pgFalta();
    const pagoTot = r2(total - falta);
    $("#pg-resumo").innerHTML = `
      <div><span>Total</span><strong>${dinheiro(total)}</strong></div>
      <div><span>Já pago</span><strong>${dinheiro(pagoTot)}</strong></div>
      <div class="${falta > 0 ? "falta" : "quitado"}"><span>Falta pagar</span><strong>${dinheiro(falta)}</strong></div>`;

    // histórico (um pagamento pode cobrir vários pedidos: mostra uma vez só)
    const vistos = new Map();
    for (const p of lista) for (const g of pagamentosDe(p)) if (!vistos.has(g.id)) vistos.set(g.id, g);
    const nomesItens = new Map();
    for (const p of lista) for (const l of p.pedido_itens || []) nomesItens.set(l.id, l.nome);
    const hist = [...vistos.values()].sort((a, b) => String(a.criado_em).localeCompare(String(b.criado_em)));
    const semForma = lista.filter(pagoSemForma);
    $("#pg-historico").innerHTML = (hist.length ? hist.map((g) => {
      const formas = (g.pagamento_formas || []).map((f) => `${forma(f.forma).nome} ${dinheiro(f.valor)}` +
        (f.forma === "dinheiro" && Number(f.troco) > 0 ? ` (recebido ${dinheiro(f.recebido)}, troco ${dinheiro(f.troco)})` : "")).join(" + ");
      const its = (g.pagamento_itens || []).map((x) => `${x.quantidade}× ${esc(nomesItens.get(x.pedido_item_id) || "item")}`).join(", ");
      return `<div class="pg-hist"><span>${hora(g.criado_em)} · <strong>${g.pagante ? esc(g.pagante) : "Cliente"}</strong> pagou <strong>${dinheiro(g.valor)}</strong>
          <br><span class="dica">${esc(formas)}${its ? ` · itens: ${its}` : ""}</span></span>
        <button type="button" class="btn pequeno claro" data-pg-estornar="${g.id}">Estornar</button></div>`;
    }).join("") : (semForma.length ? "" : `<p class="dica">Nenhum pagamento ainda.</p>`)) +
      semForma.map((p) => `<div class="pg-hist"><span>Pedido #${p.numero} marcado como pago (forma não registrada)</span>
        <button type="button" class="btn pequeno claro" data-pg-desmarcar="${p.id}">Desmarcar</button></div>`).join("");

    // área do novo pagamento
    const semBanco = Api.pagamentosNoBanco === false;
    $("#pg-form").hidden = semBanco || falta <= 0;
    $("#pg-aviso").innerHTML = semBanco
      ? `<div class="pg-alerta">Para registrar as formas de pagamento, rode de novo o arquivo <strong>supabase/schema.sql</strong> no SQL Editor do Supabase.
          ${!base.pago ? `<br><br><button type="button" class="btn pequeno" data-pg-marcar="${base.id}">Marcar como pago sem a forma</button>` : ""}</div>`
      : falta <= 0 ? `<div class="pg-quitado">✓ Conta paga</div><button type="button" class="btn bloco claro" data-fechar>Fechar</button>` : "";

    // garante que os itens escolhidos ainda existem e não foram pagos por outra pessoa
    for (const [itemId, q] of [...pg.itens]) {
      const rest = pgItensDisponiveis().find((x) => x.l.id === itemId);
      if (!rest) pg.itens.delete(itemId);
      else if (q > rest.resta) pg.itens.set(itemId, rest.resta);
    }
    pgDesenharModo();
  }

  function pgItensDisponiveis() {
    const r = [];
    for (const p of pgPedidos()) {
      if (p.pago) continue;
      for (const l of p.pedido_itens || []) {
        const resta = l.quantidade - qtdPagaDoItem(p, l.id);
        if (resta > 0) r.push({ p, l, resta });
      }
    }
    return r;
  }

  function pgDesenharModo() {
    $$("[data-pg-modo]").forEach((b) => b.setAttribute("aria-checked", String(b.dataset.pgModo === pg.modo)));
    $("#pg-modo-valor").hidden = pg.modo !== "valor";
    $("#pg-modo-itens").hidden = pg.modo !== "itens";
    if (pg.modo === "itens") {
      const disp = pgItensDisponiveis();
      const varios = pg.ids.size > 1;
      $("#pg-itens").innerHTML = disp.length ? disp.map(({ p, l, resta }) => {
        const q = pg.itens.get(l.id) || 0;
        return `<div class="pg-item"><span>${esc(l.nome)} · ${dinheiro(l.preco_unit)}
            <small>${varios ? `Pedido #${p.numero} · ` : ""}${resta < l.quantidade ? `${resta} de ${l.quantidade} ainda não pagos` : `${l.quantidade} no pedido`}</small></span>
          <div class="passo"><button type="button" data-pg-item-menos="${l.id}" aria-label="Diminuir">−</button><span>${q}</span><button type="button" data-pg-item-mais="${l.id}" data-max="${resta}" aria-label="Aumentar">+</button></div></div>`;
      }).join("") : `<p class="dica">Todos os itens já foram pagos por item. Use "Por valor" para o restante.</p>`;
    }
    pgAtualizarValores();
  }

  // valor a pagar conforme o modo escolhido
  function pgAPagar() {
    if (pg.modo === "tudo") return pgFalta();
    if (pg.modo === "valor") { const v = lerValor($("#pg-valor").value); return Number.isFinite(v) ? v : 0; }
    let s = 0;
    for (const { l } of pgItensDisponiveis()) s += (pg.itens.get(l.id) || 0) * Number(l.preco_unit);
    return r2(s);
  }

  // monta as formas e diz o que falta preencher
  function pgCalcular() {
    const aPagar = pgAPagar();
    const duas = $("#pg-duas").checked;
    const res = { aPagar, formas: [], erro: "", troco: 0, parteDinheiro: 0 };
    if (!(aPagar > 0)) { res.erro = pg.modo === "itens" ? "Escolha os itens." : "Informe o valor."; return res; }
    if (aPagar > pgFalta() + 0.005) { res.erro = `O valor passa do que falta pagar (${dinheiro(pgFalta())}).`; return res; }
    if (!pg.forma1) { res.erro = "Escolha a forma de pagamento."; return res; }
    if (duas) {
      if (!pg.forma2) { res.erro = "Escolha a 2ª forma de pagamento."; return res; }
      const v1 = lerValor($("#pg-valor1").value);
      if (!(v1 > 0) || v1 >= aPagar) { res.erro = `Digite quanto vai na 1ª forma (menos que ${dinheiro(aPagar)}).`; return res; }
      res.formas = [{ forma: pg.forma1, valor: v1 }, { forma: pg.forma2, valor: r2(aPagar - v1) }];
    } else {
      res.formas = [{ forma: pg.forma1, valor: aPagar }];
    }
    const din = res.formas.find((f) => f.forma === "dinheiro");
    if (din) {
      res.parteDinheiro = din.valor;
      const rec = $("#pg-recebido").value.trim() ? lerValor($("#pg-recebido").value) : null;
      if (rec != null) {
        if (!Number.isFinite(rec) || rec < din.valor) { res.erro = `O dinheiro recebido é menor que ${dinheiro(din.valor)}.`; return res; }
        din.recebido = rec;
        res.troco = r2(rec - din.valor);
      }
    }
    return res;
  }

  function pgAtualizarValores() {
    const duas = $("#pg-duas").checked;
    if (!duas) pg.forma2 = null;
    if (pg.forma2 === pg.forma1) pg.forma2 = null;
    const chips = (sel, escolhida, bloqueada) => FORMAS.map((f) =>
      `<button type="button" role="radio" data-forma="${f.id}" aria-checked="${f.id === escolhida}" ${f.id === bloqueada ? "disabled" : ""}>${f.nome}</button>`).join("");
    $("#pg-forma1").innerHTML = chips("#pg-forma1", pg.forma1, null);
    $("#pg-forma2").innerHTML = chips("#pg-forma2", pg.forma2, pg.forma1);
    $("#pg-bloco-duas").hidden = !duas;
    $("#pg-rotulo-forma1").textContent = duas ? "1ª forma de pagamento" : "Forma de pagamento";
    $("#pg-rotulo-valor1").textContent = `Valor no ${pg.forma1 ? forma(pg.forma1).nome : "1ª forma"} (R$)`;

    const c = pgCalcular();
    $("#pg-apagar").textContent = dinheiro(c.aPagar);
    const v1 = lerValor($("#pg-valor1").value);
    $("#pg-valor2").textContent = dinheiro(duas && v1 > 0 ? Math.max(0, r2(c.aPagar - v1)) : 0);
    const temDinheiro = pg.forma1 === "dinheiro" || (duas && pg.forma2 === "dinheiro");
    $("#pg-bloco-dinheiro").hidden = !temDinheiro;
    if (temDinheiro) {
      const parte = pg.forma1 === "dinheiro" ? (duas ? (v1 > 0 ? v1 : 0) : c.aPagar) : (duas && v1 > 0 ? r2(c.aPagar - v1) : 0);
      $("#pg-rotulo-recebido").textContent = `Dinheiro recebido (R$)${parte > 0 ? ` · em dinheiro: ${dinheiro(parte)}` : ""}`;
      const recTxt = $("#pg-recebido").value.trim();
      const rec = lerValor(recTxt);
      const t = $("#pg-troco");
      t.classList.remove("erro");
      if (!recTxt) t.innerHTML = `<span class="dica">Digite quanto o cliente entregou para calcular o troco.</span>`;
      else if (!Number.isFinite(rec)) { t.textContent = "Valor inválido."; t.classList.add("erro"); }
      else if (parte > 0 && rec < parte) { t.textContent = `Faltam ${dinheiro(r2(parte - rec))}.`; t.classList.add("erro"); }
      else t.innerHTML = `Troco: <strong>${dinheiro(Math.max(0, r2(rec - parte)))}</strong>`;
    }
    const btn = $("#pg-registrar");
    btn.disabled = !!c.erro;
    btn.title = c.erro || "";
    btn.textContent = c.erro ? "Registrar pagamento" : `Registrar pagamento de ${dinheiro(c.aPagar)}`;
  }

  let pgEnviando = false;
  $("#form-pagar").addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!pg || pgEnviando) return;
    const c = pgCalcular();
    if (c.erro) return toast(c.erro, "erro");
    const btn = $("#pg-registrar");
    pgEnviando = true;
    btn.disabled = true;
    btn.textContent = "Registrando…";
    try {
      await Api.registrarPagamento({
        pedidos: [...pg.ids],
        modo: pg.modo === "itens" ? "itens" : "valor",
        valor: c.aPagar,
        itens: [...pg.itens].filter(([, q]) => q > 0).map(([pedido_item_id, quantidade]) => ({ pedido_item_id, quantidade })),
        formas: c.formas,
        pagante: $("#pg-pagante").value.trim(),
      });
      toast(c.troco > 0 ? `Pagamento registrado. Troco: ${dinheiro(c.troco)}` : "Pagamento registrado.");
      pgLimparForm();
      await carregarPedidos();
      if (pg && pg.modo === "valor") {
        const falta = pgFalta();
        if (lerValor($("#pg-valor").value) > falta) $("#pg-valor").value = falta > 0 ? valorInput(falta) : "";
        pgAtualizarValores();
      }
    } catch (err) {
      toast(msgErro(err), "erro");
    } finally {
      pgEnviando = false;
      if (pg) pgAtualizarValores();
    }
  });

  $("#modal-pagar").addEventListener("click", async (e) => {
    if (!pg) return;
    const t = e.target;
    if (t.matches("[data-fechar]") || t.id === "modal-pagar") return fecharPagamento();
    const modo = t.closest("[data-pg-modo]");
    const fBtn = t.closest("[data-forma]");
    const div = t.closest("[data-pg-dividir]");
    const mais = t.closest("[data-pg-item-mais]");
    const menos = t.closest("[data-pg-item-menos]");
    const estornar = t.closest("[data-pg-estornar]");
    const desmarcar = t.closest("[data-pg-desmarcar]");
    const marcar = t.closest("[data-pg-marcar]");
    if (modo) {
      pg.modo = modo.dataset.pgModo;
      pgDesenharModo();
      if (pg.modo === "valor") $("#pg-valor").focus();
    } else if (fBtn && !fBtn.disabled) {
      if (fBtn.parentElement.id === "pg-forma1") pg.forma1 = fBtn.dataset.forma;
      else pg.forma2 = fBtn.dataset.forma;
      pgAtualizarValores();
      if (fBtn.dataset.forma === "dinheiro") $("#pg-recebido").focus();
    } else if (div) {
      const n = parseInt($("#pg-pessoas").value, 10);
      if (!(n >= 2 && n <= 100)) { toast("Digite em quantas pessoas dividir (de 2 a 100).", "erro"); $("#pg-pessoas").focus(); return; }
      $("#pg-valor").value = valorInput(r2(pgFalta() / n));
      pgAtualizarValores();
    } else if (mais) {
      const id = Number(mais.dataset.pgItemMais);
      pg.itens.set(id, Math.min(Number(mais.dataset.max), (pg.itens.get(id) || 0) + 1));
      pgDesenharModo();
    } else if (menos) {
      const id = Number(menos.dataset.pgItemMenos);
      const q = (pg.itens.get(id) || 0) - 1;
      if (q > 0) pg.itens.set(id, q); else pg.itens.delete(id);
      pgDesenharModo();
    } else if (t.closest("[data-pg-ver-todos]")) {
      pg.verTodos = true;
      pgRedesenhar();
    } else if (estornar) {
      if (!confirm("Estornar este pagamento? Ele será apagado e o valor volta a ficar em aberto.")) return;
      try {
        await Api.estornarPagamento(Number(estornar.dataset.pgEstornar));
        toast("Pagamento estornado.");
        await carregarPedidos();
      } catch (err) { toast(msgErro(err), "erro"); }
    } else if (desmarcar || marcar) {
      const id = Number((desmarcar || marcar).dataset[desmarcar ? "pgDesmarcar" : "pgMarcar"]);
      await mudarPedido(id, { pago: !!marcar });
      pgRedesenhar();
    }
  });
  $("#modal-pagar").addEventListener("change", (e) => {
    if (!pg) return;
    const cb = e.target.closest("[data-pg-pedido]");
    if (cb) {
      const id = Number(cb.dataset.pgPedido);
      if (cb.checked) pg.ids.add(id); else if (id !== pg.base) pg.ids.delete(id);
      pgRedesenhar();
    } else if (e.target.id === "pg-duas") {
      pgAtualizarValores();
      if (e.target.checked) $("#pg-valor1").focus();
    }
  });
  $("#modal-pagar").addEventListener("input", (e) => {
    if (pg && ["pg-valor", "pg-valor1", "pg-recebido"].includes(e.target.id)) pgAtualizarValores();
  });
  $("#pg-pessoas").addEventListener("keydown", (e) => {
    if (e.key === "Enter") { e.preventDefault(); $("[data-pg-dividir]").click(); }
  });
  $("#pg-imprimir").addEventListener("click", () => { if (pg) imprimirCupom(pgPedidos(), { conta: true }); });

  // ---------- Impressão do cupom (impressora térmica 80 mm) ----------
  function impressaoAutomatica() { return localStorage.getItem("mamute_imprimir_auto") === "1"; }
  const lin = () => `<div class="cp-linha"></div>`;
  const par = (a, b, cls) => `<div class="cp-par${cls ? " " + cls : ""}"><span>${a}</span><span>${b}</span></div>`;
  const brl = (v) => r2(v).toFixed(2).replace(".", ",");
  function cupomItens(p) {
    return (p.pedido_itens || []).map((l) =>
      par(`${l.quantidade}x ${esc(l.nome)}`, brl(l.quantidade * Number(l.preco_unit))) +
      (l.observacao ? `<div class="cp-obs">  &gt; ${esc(l.observacao)}</div>` : "")).join("");
  }
  function cupomPagamento(lista) {
    const pags = new Map();
    for (const p of lista) for (const g of pagamentosDe(p)) pags.set(g.id, g);
    let h = "";
    for (const g of pags.values()) {
      const formas = (g.pagamento_formas || []).map((f) => `${forma(f.forma).nome} ${brl(f.valor)}`).join(" + ");
      h += `<div class="cp-pag">${hora(g.criado_em)} ${g.pagante ? esc(g.pagante) + ": " : ""}${esc(formas)}</div>`;
      for (const f of g.pagamento_formas || []) {
        if (f.forma === "dinheiro" && f.recebido != null) h += `<div class="cp-pag">   Recebido ${brl(f.recebido)} · Troco ${brl(f.troco)}</div>`;
      }
    }
    const falta = r2(lista.reduce((s, p) => s + faltaPagar(p), 0));
    const semForma = lista.some(pagoSemForma);
    if (!pags.size && !semForma) h += `<div class="cp-destaque">NÃO PAGO</div>`;
    else if (falta > 0) h += par("<strong>FALTA PAGAR</strong>", `<strong>R$ ${brl(falta)}</strong>`);
    else h += `<div class="cp-destaque">PAGO</div>`;
    return h;
  }
  function cupomPedido(p) {
    return `<section class="cupom">
      <div class="cp-loja">${esc(config.nome_loja)}</div>
      ${lin()}
      <div class="cp-numero">PEDIDO Nº ${p.numero}</div>
      <div class="cp-centro"><strong>${esc(textoLocal(p))}</strong> · ${esc(p.cliente_nome)}</div>
      <div class="cp-centro">${U.data(p.criado_em)} ${hora(p.criado_em)}</div>
      ${p.editado_em ? `<div class="cp-centro"><strong>ALTERADO às ${hora(p.editado_em)}</strong></div>` : ""}
      ${lin()}
      ${cupomItens(p)}
      ${p.observacao ? `${lin()}<div class="cp-obs-geral">OBS: ${esc(p.observacao)}</div>` : ""}
      ${lin()}
      ${par("<strong>TOTAL</strong>", `<strong>R$ ${brl(p.total)}</strong>`, "cp-total")}
      ${cupomPagamento([p])}
      ${lin()}
      <div class="cp-rodape">Não é documento fiscal</div>
    </section>`;
  }
  function cupomConta(lista) {
    const total = lista.reduce((s, p) => s + Number(p.total), 0);
    return `<section class="cupom">
      <div class="cp-loja">${esc(config.nome_loja)}</div>
      ${lin()}
      <div class="cp-numero">CONTA</div>
      <div class="cp-centro">${esc(textoLocal(lista[0]))} · ${esc(lista[0].cliente_nome)}</div>
      <div class="cp-centro">${U.data(new Date().toISOString())} ${hora(new Date().toISOString())}</div>
      ${lista.map((p) => `${lin()}<div><strong>Pedido nº ${p.numero}</strong> · ${hora(p.criado_em)}${lista.length > 1 && p.cliente_nome !== lista[0].cliente_nome ? ` · ${esc(p.cliente_nome)}` : ""}</div>${cupomItens(p)}`).join("")}
      ${lin()}
      ${par("<strong>TOTAL</strong>", `<strong>R$ ${brl(total)}</strong>`, "cp-total")}
      ${cupomPagamento(lista)}
      ${lin()}
      <div class="cp-rodape">Não é documento fiscal</div>
    </section>`;
  }
  function imprimirCupom(lista, opc) {
    opc = opc || {};
    if (!lista.length) return;
    const area = $("#cupom");
    area.innerHTML = opc.conta ? cupomConta(lista) : lista.map(cupomPedido).join("");
    area.hidden = false;
    // a página tem a altura do cupom, para a impressora não puxar papel em branco
    const pxParaMm = 25.4 / 96;
    const altura = Math.max(...$$(".cupom", area).map((c) => c.getBoundingClientRect().height)) * pxParaMm + 8;
    const estilo = document.createElement("style");
    estilo.id = "estilo-cupom";
    estilo.textContent = `@page { size: 80mm ${Math.ceil(altura)}mm; margin: 0; }`;
    document.head.appendChild(estilo);
    document.body.classList.add("imprimindo-cupom");
    const limpar = () => {
      document.body.classList.remove("imprimindo-cupom");
      estilo.remove();
      area.hidden = true;
      area.innerHTML = "";
      window.removeEventListener("afterprint", limpar);
    };
    window.addEventListener("afterprint", limpar);
    setTimeout(() => { window.print(); setTimeout(limpar, 500); }, 50);
  }

  // ---------- Cardápio ----------
  async function carregarCardapio() {
    [categorias, itens] = await Promise.all([Api.listCategorias(), Api.listItens()]);
    desenharItens();
    desenharCategorias();
  }
  const nomeCategoria = (id) => (categorias.find((c) => c.id === id) || {}).nome || "Sem categoria";

  function desenharItens() {
    if (!itens.length) {
      $("#tabela-itens").innerHTML = `<p class="dica">Nenhum item cadastrado. Clique em "+ Novo item".</p>`;
      return;
    }
    const ordenados = [...itens].sort((a, b) =>
      nomeCategoria(a.categoria_id).localeCompare(nomeCategoria(b.categoria_id)) || (a.ordem - b.ordem) || a.nome.localeCompare(b.nome));
    $("#tabela-itens").innerHTML = `
      <div class="tabela-rolagem"><table class="tabela">
        <thead><tr><th>Foto</th><th>Item</th><th>Categoria</th><th class="num">Preço</th><th>Disponível</th><th></th></tr></thead>
        <tbody>${ordenados.map((it) => `
          <tr>
            <td>${it.foto_url ? `<img class="miniatura" src="${esc(it.foto_url)}" alt="">` : `<div class="miniatura foto-vazia"></div>`}</td>
            <td><strong>${esc(it.nome)}</strong><br><span class="dica">${esc(it.descricao)}</span>${it.ingredientes ? `<br><span class="dica"><em>Ingredientes:</em> ${esc(it.ingredientes)}</span>` : ""}</td>
            <td>${esc(nomeCategoria(it.categoria_id))}</td>
            <td class="num">${dinheiro(it.preco)}</td>
            <td><label class="interruptor" style="margin:0"><input type="checkbox" data-disp="${it.id}" ${it.disponivel ? "checked" : ""}> <span>${it.disponivel ? "Sim" : "Esgotado"}</span></label></td>
            <td style="white-space:nowrap">
              <button class="btn pequeno claro" data-editar="${it.id}">Editar</button>
              <button class="btn pequeno perigo" data-excluir="${it.id}">Excluir</button>
            </td>
          </tr>`).join("")}
        </tbody></table></div>`;
  }

  function desenharCategorias() {
    $("#lista-categorias").innerHTML = categorias.length ? categorias.map((c) => `
      <div class="cat-linha">
        <input type="number" value="${c.ordem}" data-cat-ordem="${c.id}" title="Ordem" aria-label="Ordem">
        <input type="text" value="${esc(c.nome)}" maxlength="40" data-cat-nome="${c.id}" aria-label="Nome da categoria">
        <span class="dica">${(() => { const n = itens.filter((i) => i.categoria_id === c.id).length; return n === 1 ? "1 item" : n + " itens"; })()}</span>
        <button class="btn pequeno claro" data-cat-salvar="${c.id}">Salvar</button>
        <button class="btn pequeno perigo" data-cat-excluir="${c.id}">Excluir</button>
      </div>`).join("") : `<p class="dica">Nenhuma categoria.</p>`;
  }

  $("#form-categoria").addEventListener("submit", async (e) => {
    e.preventDefault();
    const nome = $("#nova-categoria").value.trim();
    if (!nome) return;
    try {
      const ordem = categorias.reduce((m, c) => Math.max(m, c.ordem || 0), 0) + 1;
      await Api.saveCategoria({ nome, ordem });
      $("#nova-categoria").value = "";
      await carregarCardapio();
      toast("Categoria adicionada.");
    } catch (err) { toast(msgErro(err), "erro"); }
  });

  // item: abrir/salvar
  let itemEditando = null;
  let novaFoto = null;     // Blob a enviar
  let removerFoto = false;

  function abrirItem(it) {
    itemEditando = it || null;
    novaFoto = null;
    removerFoto = false;
    $("#titulo-item").textContent = it ? "Editar item" : "Novo item";
    $("#item-nome").value = it ? it.nome : "";
    $("#item-desc").value = it ? it.descricao : "";
    $("#item-ingredientes").value = it ? (it.ingredientes || "") : "";
    $("#item-preco").value = it ? Number(it.preco).toFixed(2).replace(".", ",") : "";
    $("#item-ordem").value = it ? it.ordem : 0;
    $("#item-disponivel").checked = it ? it.disponivel : true;
    $("#item-categoria").innerHTML = `<option value="">Sem categoria</option>` +
      categorias.map((c) => `<option value="${c.id}">${esc(c.nome)}</option>`).join("");
    $("#item-categoria").value = it && it.categoria_id ? String(it.categoria_id) : (categorias[0] ? String(categorias[0].id) : "");
    $("#item-foto").value = "";
    mostrarPrevia(it && it.foto_url);
    $("#modal-item").hidden = false;
    $("#item-nome").focus();
  }
  function mostrarPrevia(url) {
    const p = $("#foto-previa");
    p.classList.toggle("foto-vazia", !url);
    p.style.backgroundImage = url ? `url("${url.replace(/"/g, "%22")}")` : "";
  }
  function fecharItem() { $("#modal-item").hidden = true; }

  $("#btn-novo-item").addEventListener("click", () => abrirItem(null));
  $("#item-foto").addEventListener("change", async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    try {
      novaFoto = await U.redimensionarImagem(f, Api.modo === "demo" ? 500 : 900);
      removerFoto = false;
      mostrarPrevia(URL.createObjectURL(novaFoto));
    } catch (err) { toast(msgErro(err), "erro"); }
  });
  $("#btn-tirar-foto").addEventListener("click", () => { novaFoto = null; removerFoto = true; mostrarPrevia(null); });

  $("#form-item").addEventListener("submit", async (e) => {
    e.preventDefault();
    const nome = $("#item-nome").value.trim();
    const preco = Number($("#item-preco").value.replace(/\s|R\$/g, "").replace(/\.(?=\d{3}(\D|$))/g, "").replace(",", "."));
    if (!nome) { toast("Informe o nome do item.", "erro"); return; }
    if (!(preco >= 0) || $("#item-preco").value.trim() === "") { toast("Preço inválido. Use por exemplo 7,50.", "erro"); return; }
    const btn = $("#btn-salvar-item");
    btn.disabled = true;
    btn.textContent = "Salvando…";
    try {
      const antiga = itemEditando && itemEditando.foto_url;
      let foto_url = antiga || null;
      if (novaFoto) foto_url = await Api.uploadFoto(novaFoto);
      else if (removerFoto) foto_url = null;
      await Api.saveItem({
        id: itemEditando && itemEditando.id,
        nome,
        descricao: $("#item-desc").value.trim(),
        ingredientes: $("#item-ingredientes").value.trim(),
        preco: Math.round(preco * 100) / 100,
        categoria_id: Number($("#item-categoria").value) || null,
        ordem: Number($("#item-ordem").value) || 0,
        disponivel: $("#item-disponivel").checked,
        foto_url,
      });
      if (antiga && antiga !== foto_url) Api.apagarFoto(antiga);
      fecharItem();
      await carregarCardapio();
      toast("Item salvo.");
    } catch (err) {
      toast(msgErro(err), "erro");
    } finally {
      btn.disabled = false;
      btn.textContent = "Salvar";
    }
  });

  document.addEventListener("click", async (e) => {
    const t = e.target;
    if (t.matches("#modal-item [data-fechar]") || t.id === "modal-item") return fecharItem();
    const ed = t.closest("[data-editar]");
    const ex = t.closest("[data-excluir]");
    const cs = t.closest("[data-cat-salvar]");
    const ce = t.closest("[data-cat-excluir]");
    try {
      if (ed) abrirItem(itens.find((i) => i.id === Number(ed.dataset.editar)));
      else if (ex) {
        const it = itens.find((i) => i.id === Number(ex.dataset.excluir));
        if (it && confirm(`Excluir "${it.nome}" do cardápio? Isso não pode ser desfeito.\n(Para tirar só por hoje, desmarque "Disponível".)`)) {
          await Api.deleteItem(it);
          await carregarCardapio();
          toast("Item excluído.");
        }
      } else if (cs) {
        const id = Number(cs.dataset.catSalvar);
        const nome = $(`[data-cat-nome="${id}"]`).value.trim();
        if (!nome) return toast("O nome não pode ficar vazio.", "erro");
        await Api.saveCategoria({ id, nome, ordem: Number($(`[data-cat-ordem="${id}"]`).value) || 0 });
        await carregarCardapio();
        toast("Categoria salva.");
      } else if (ce) {
        const c = categorias.find((x) => x.id === Number(ce.dataset.catExcluir));
        if (c && confirm(`Excluir a categoria "${c.nome}"? Os itens dela ficam "Sem categoria".`)) {
          await Api.deleteCategoria(c.id);
          await carregarCardapio();
        }
      }
    } catch (err) { toast(msgErro(err), "erro"); }
  });

  document.addEventListener("change", async (e) => {
    const d = e.target.closest("[data-disp]");
    if (!d) return;
    try {
      await Api.setDisponivel(Number(d.dataset.disp), d.checked);
      await carregarCardapio();
      toast(d.checked ? "Item disponível." : "Item marcado como esgotado.");
    } catch (err) { toast(msgErro(err), "erro"); d.checked = !d.checked; }
  });

  // ---------- Relatório ----------
  function periodo(tipo) {
    const hoje = inicioDoDia(new Date());
    let de = hoje, ate = hoje;
    if (tipo === "ontem") { de = ate = somaDias(hoje, -1); }
    else if (tipo === "7") { de = somaDias(hoje, -6); }
    else if (tipo === "mes") { de = new Date(hoje.getFullYear(), hoje.getMonth(), 1); }
    else if (tipo === "mes-passado") {
      de = new Date(hoje.getFullYear(), hoje.getMonth() - 1, 1);
      ate = new Date(hoje.getFullYear(), hoje.getMonth(), 0);
    }
    $("#rel-de").value = paraInputData(de);
    $("#rel-ate").value = paraInputData(ate);
    gerarRelatorio();
  }
  $$("[data-periodo]").forEach((b) => b.addEventListener("click", () => periodo(b.dataset.periodo)));
  $("#btn-gerar").addEventListener("click", gerarRelatorio);

  async function gerarRelatorio() {
    if (!$("#rel-de").value || !$("#rel-ate").value) return toast("Escolha as datas.", "erro");
    const de = deInputData($("#rel-de").value);
    const ate = somaDias(deInputData($("#rel-ate").value), 1);
    if (ate <= de) return toast("A data final deve ser depois da inicial.", "erro");
    $("#relatorio").innerHTML = `<p class="dica">Carregando…</p>`;
    let pedidos;
    try {
      pedidos = await Api.listPedidos(de.toISOString(), ate.toISOString());
    } catch (e) {
      $("#relatorio").innerHTML = "";
      return toast(msgErro(e), "erro");
    }
    relatorioAtual = { pedidos, de, ate };
    const validos = pedidos.filter((p) => p.status !== "cancelado");
    const cancelados = pedidos.length - validos.length;
    const fat = validos.reduce((s, p) => s + Number(p.total), 0);
    const naoPagos = validos.filter((p) => faltaPagar(p) > 0);
    const valorNaoPago = naoPagos.reduce((s, p) => s + faltaPagar(p), 0);

    // formas de pagamento (dos pedidos do período)
    const porForma = new Map(FORMAS.map((f) => [f.id, { valor: 0, pags: new Set() }]));
    let troco = 0, semForma = 0, nSemForma = 0, divididos = 0;
    const pagsVistos = new Set();
    for (const p of validos) {
      const gs = pagamentosDe(p);
      if (gs.length > 1) divididos++;
      for (const g of gs) {
        const fr = Number(g.valor) ? g.parte / Number(g.valor) : 0;
        for (const f of g.pagamento_formas || []) {
          const r = porForma.get(f.forma) || { valor: 0, pags: new Set() };
          r.valor += Number(f.valor) * fr;
          r.pags.add(g.id);
          porForma.set(f.forma, r);
          if (!pagsVistos.has(g.id)) troco += Number(f.troco) || 0;
        }
        pagsVistos.add(g.id);
      }
      if (pagoSemForma(p)) { semForma += Number(p.total) - valorPago(p); nSemForma++; }
    }
    const recebido = [...porForma.values()].reduce((s, r) => s + r.valor, 0) + semForma;

    const porItem = new Map();
    let qtdItens = 0;
    for (const p of validos) for (const l of p.pedido_itens || []) {
      const r = porItem.get(l.nome) || { nome: l.nome, qtd: 0, valor: 0 };
      r.qtd += l.quantidade;
      r.valor += l.quantidade * Number(l.preco_unit);
      qtdItens += l.quantidade;
      porItem.set(l.nome, r);
    }
    const itensOrd = [...porItem.values()].sort((a, b) => b.valor - a.valor);

    const porDia = new Map();
    for (const p of validos) {
      const k = paraInputData(new Date(p.criado_em));
      const r = porDia.get(k) || { dia: k, n: 0, valor: 0 };
      r.n++; r.valor += Number(p.total);
      porDia.set(k, r);
    }
    const dias = [...porDia.values()].sort((a, b) => a.dia.localeCompare(b.dia));
    const mesa = validos.filter((p) => p.tipo === "mesa");
    const viagem = validos.filter((p) => p.tipo === "viagem");
    const balcao = validos.filter((p) => p.tipo === "balcao");
    const soma = (l) => l.reduce((s, p) => s + Number(p.total), 0);
    const fmtDia = (k) => k.split("-").reverse().join("/");

    $("#relatorio").innerHTML = `
      <div class="relatorio">
        <div class="kpis">
          <div class="kpi"><span>Faturamento</span><strong>${dinheiro(fat)}</strong></div>
          <div class="kpi"><span>Pedidos</span><strong>${validos.length}</strong></div>
          <div class="kpi"><span>Ticket médio</span><strong>${dinheiro(validos.length ? fat / validos.length : 0)}</strong></div>
          <div class="kpi"><span>Itens vendidos</span><strong>${qtdItens}</strong></div>
          <div class="kpi"><span>Recebido</span><strong>${dinheiro(recebido)}</strong></div>
          <div class="kpi"><span>Falta receber</span><strong>${naoPagos.length} · ${dinheiro(valorNaoPago)}</strong></div>
          <div class="kpi"><span>Cancelados</span><strong>${cancelados}</strong></div>
        </div>
        <div class="duas-tabelas">
          <div>
            <h3>Vendas por item</h3>
            ${itensOrd.length ? `<table class="tabela"><thead><tr><th>Item</th><th class="num">Qtd.</th><th class="num">Total</th><th class="num">%</th></tr></thead><tbody>
              ${itensOrd.map((r) => `<tr><td>${esc(r.nome)}</td><td class="num">${r.qtd}</td><td class="num">${dinheiro(r.valor)}</td><td class="num">${fat ? Math.round((r.valor / fat) * 100) : 0}%</td></tr>`).join("")}
            </tbody></table>` : `<p class="dica">Sem vendas no período.</p>`}
          </div>
          <div>
            <h3>Vendas por dia</h3>
            ${dias.length ? `<table class="tabela"><thead><tr><th>Dia</th><th class="num">Pedidos</th><th class="num">Total</th></tr></thead><tbody>
              ${dias.map((d) => `<tr><td>${fmtDia(d.dia)}</td><td class="num">${d.n}</td><td class="num">${dinheiro(d.valor)}</td></tr>`).join("")}
            </tbody></table>` : `<p class="dica">Sem vendas no período.</p>`}
            <h3>Por forma de pagamento</h3>
            <table class="tabela"><thead><tr><th>Forma</th><th class="num">Pagamentos</th><th class="num">Total</th><th class="num">%</th></tr></thead><tbody>
              ${[...porForma].map(([id, r]) => `<tr><td>${esc(forma(id).nome)}</td><td class="num">${r.pags.size}</td><td class="num">${dinheiro(r.valor)}</td><td class="num">${recebido ? Math.round((r.valor / recebido) * 100) : 0}%</td></tr>`).join("")}
              ${nSemForma ? `<tr><td>Pago sem forma registrada</td><td class="num">${nSemForma}</td><td class="num">${dinheiro(semForma)}</td><td class="num">${recebido ? Math.round((semForma / recebido) * 100) : 0}%</td></tr>` : ""}
              <tr><td><strong>Total recebido</strong></td><td class="num"></td><td class="num"><strong>${dinheiro(recebido)}</strong></td><td class="num"></td></tr>
              <tr><td>Falta receber</td><td class="num">${naoPagos.length}</td><td class="num">${dinheiro(valorNaoPago)}</td><td class="num"></td></tr>
            </tbody></table>
            <p class="dica">${troco > 0 ? `Troco dado em dinheiro: ${dinheiro(troco)} (já descontado). ` : ""}${divididos ? `${divididos} pedido(s) pagos em partes.` : ""}</p>
            <h3>Por origem do pedido</h3>
            <table class="tabela"><thead><tr><th>Tipo</th><th class="num">Pedidos</th><th class="num">Total</th></tr></thead><tbody>
              <tr><td>Na mesa</td><td class="num">${mesa.length}</td><td class="num">${dinheiro(soma(mesa))}</td></tr>
              <tr><td>Tablet do balcão</td><td class="num">${balcao.length}</td><td class="num">${dinheiro(soma(balcao))}</td></tr>
              <tr><td>Para viagem</td><td class="num">${viagem.length}</td><td class="num">${dinheiro(soma(viagem))}</td></tr>
            </tbody></table>
          </div>
        </div>
      </div>`;
  }

  $("#btn-csv").addEventListener("click", () => {
    if (!relatorioAtual) return toast("Gere o relatório primeiro.", "erro");
    const linhas = [["Data", "Hora", "Número", "Cliente", "Tipo", "Mesa", "Itens", "Total", "Situação", "Pago",
      "Valor pago", "Falta pagar", ...FORMAS.map((f) => f.nome), "Pagantes"]];
    const br = (v) => r2(v).toFixed(2).replace(".", ",");
    for (const p of relatorioAtual.pedidos) {
      linhas.push([
        U.data(p.criado_em), hora(p.criado_em), p.numero, p.cliente_nome,
        textoLocal(p).replace(/ \d+$/, ""), p.mesa || "",
        (p.pedido_itens || []).map((l) => `${l.quantidade}x ${l.nome}`).join(" | "),
        Number(p.total).toFixed(2).replace(".", ","), p.status, p.pago ? "Sim" : (valorPago(p) > 0 ? "Parcial" : "Não"),
        br(p.pago ? Number(p.total) : valorPago(p)), br(p.status === "cancelado" ? 0 : faltaPagar(p)),
        ...(() => { const m = porFormaDoPedido(p); return FORMAS.map((f) => (m.get(f.id) ? br(m.get(f.id)) : "")); })(),
        pagamentosDe(p).map((g) => g.pagante).filter(Boolean).join(" | "),
      ]);
    }
    const csv = "\ufeff" + linhas.map((l) => l.map((c) => {
      let s = String(c);
      if (/^[=+\-@]/.test(s)) s = "'" + s; // evita fórmulas ao abrir no Excel
      return `"${s.replace(/"/g, '""')}"`;
    }).join(";")).join("\r\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    a.download = `vendas_${$("#rel-de").value}_a_${$("#rel-ate").value}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });

  // ---------- QR Codes ----------
  function urlBase() {
    const salvo = localStorage.getItem("mamute_qr_base");
    if (salvo) return salvo;
    return location.href.split(/[?#]/)[0].replace(/caixa\.html$/, "").replace(/\/?$/, "/");
  }
  function svgQr(texto) {
    const q = window.qrcode(0, "M");
    q.addData(texto);
    q.make();
    return q.createSvgTag({ cellSize: 4, margin: 2, scalable: true });
  }
  function desenharQr() {
    const base = $("#qr-base").value.trim() || urlBase();
    $("#qr-base").value = base;
    $("#qr-aviso").hidden = !/localhost|127\.0\.0\.1|^file:/.test(base);
    const sep = base.includes("?") ? "&" : "?";
    const cartoes = [];
    for (let i = 1; i <= config.num_mesas; i++) {
      cartoes.push({ titulo: `Mesa ${i}`, url: `${base}${sep}mesa=${i}` });
    }
    cartoes.push({ titulo: "Para viagem", url: `${base}${sep}viagem` });
    $("#link-balcao").textContent = `${base}${sep}balcao`;
    $("#link-balcao").href = `${base}${sep}balcao`;
    $("#grade-qr").innerHTML = cartoes.map((c) => `
      <div class="qr-cartao">
        <img class="logo" src="img/logo.jpg" alt="">
        <h3>${esc(c.titulo)}</h3>
        <div class="qr">${svgQr(c.url)}</div>
        <p><strong>Faça seu pedido aqui!</strong></p>
        <p class="dica">Aponte a câmera do celular</p>
      </div>`).join("");
  }
  $("#qr-base").addEventListener("change", () => {
    let v = $("#qr-base").value.trim();
    if (v) localStorage.setItem("mamute_qr_base", v);
    else localStorage.removeItem("mamute_qr_base");
    desenharQr();
  });
  $("#btn-imprimir").addEventListener("click", () => window.print());

  // ---------- Ajustes ----------
  async function carregarConfig() {
    config = await Api.getConfig();
    $("#nome-loja").textContent = config.nome_loja;
  }
  function preencherAjustes() {
    $("#aj-nome").value = config.nome_loja;
    $("#aj-mesas").value = config.num_mesas;
    $("#aj-aceitando").checked = config.aceitando_pedidos;
    $("#aj-edita").value = config.cliente_edita_ate || "recebido";
    $("#aj-edita").closest("label").hidden = !("cliente_edita_ate" in config);
    $("#aj-imprimir-auto").checked = impressaoAutomatica();
  }
  $("#aj-imprimir-auto").addEventListener("change", (e) => {
    if (e.target.checked) localStorage.setItem("mamute_imprimir_auto", "1");
    else localStorage.removeItem("mamute_imprimir_auto");
    toast(e.target.checked ? "Pedidos novos e alterados serão impressos neste computador." : "Impressão automática desligada neste computador.");
  });
  $("#btn-teste-impressao").addEventListener("click", () => {
    imprimirCupom([{
      id: 0, numero: 0, cliente_nome: "Teste de impressão", tipo: "balcao", mesa: null, criado_em: new Date().toISOString(),
      observacao: "Se este cupom saiu inteiro e legível, a impressora está pronta.", total: 12.5, pago: false, status: "recebido",
      pedido_itens: [{ id: 1, nome: "Espresso", quantidade: 2, preco_unit: 6.25, observacao: "sem açúcar" }],
    }]);
  });
  $("#form-ajustes").addEventListener("submit", async (e) => {
    e.preventDefault();
    const num = parseInt($("#aj-mesas").value, 10);
    if (!(num >= 1 && num <= 200)) return toast("Número de mesas deve ser entre 1 e 200.", "erro");
    try {
      config = await Api.saveConfig({
        nome_loja: $("#aj-nome").value.trim() || "Mamute Café",
        num_mesas: num,
        aceitando_pedidos: $("#aj-aceitando").checked,
        ...("cliente_edita_ate" in config ? { cliente_edita_ate: $("#aj-edita").value } : {}),
      });
      $("#nome-loja").textContent = config.nome_loja;
      toast("Ajustes salvos.");
    } catch (err) { toast(msgErro(err), "erro"); }
  });
  // ---------- Usuários do caixa ----------
  const dataHora = (iso) => (iso ? `${U.data(iso)} ${hora(iso)}` : "nunca");
  async function carregarUsuarios() {
    const el = $("#lista-usuarios");
    try {
      const lista = await Api.listarUsuarios();
      el.innerHTML = `
        <div class="tabela-rolagem"><table class="tabela">
          <thead><tr><th>E-mail</th><th>Criado em</th><th>Último acesso</th><th></th></tr></thead>
          <tbody>${lista.map((u) => `
            <tr>
              <td>${esc(u.email)} ${u.sou_eu ? `<span class="voce">você</span>` : ""}</td>
              <td>${u.criado_em ? U.data(u.criado_em) : ""}</td>
              <td>${dataHora(u.ultimo_acesso)}</td>
              <td>${u.sou_eu ? "" : `<button class="btn pequeno perigo" data-remover-usuario="${esc(u.user_id)}" data-email="${esc(u.email)}">Remover</button>`}</td>
            </tr>`).join("")}
          </tbody></table></div>`;
    } catch (e) {
      el.innerHTML = `<p class="dica">Não foi possível carregar os usuários. ${esc(msgErro(e))}</p>`;
    }
  }
  $("#form-usuario").addEventListener("submit", async (e) => {
    e.preventDefault();
    const email = $("#nu-email").value.trim().toLowerCase();
    const senha = $("#nu-senha").value;
    if (senha.length < 6) return toast("A senha precisa ter pelo menos 6 caracteres.", "erro");
    const btn = $("#form-usuario button");
    btn.disabled = true;
    btn.textContent = "Criando…";
    try {
      await Api.criarUsuario(email, senha);
      $("#nu-email").value = "";
      $("#nu-senha").value = "";
      toast(`Usuário ${email} criado. Ele já pode entrar no caixa.`);
      carregarUsuarios();
    } catch (err) {
      toast(msgErro(err), "erro");
    } finally {
      btn.disabled = false;
      btn.textContent = "Criar usuário";
    }
  });
  document.addEventListener("click", async (e) => {
    const b = e.target.closest("[data-remover-usuario]");
    if (!b) return;
    if (!confirm(`Remover o acesso de ${b.dataset.email} ao caixa? A conta será apagada.`)) return;
    try {
      await Api.removerUsuario(b.dataset.removerUsuario);
      toast("Usuário removido.");
      carregarUsuarios();
    } catch (err) { toast(msgErro(err), "erro"); }
  });
  $("#form-senha").addEventListener("submit", async (e) => {
    e.preventDefault();
    const nova = $("#ms-nova").value;
    if (nova.length < 6) return toast("A senha precisa ter pelo menos 6 caracteres.", "erro");
    if (nova !== $("#ms-repete").value) return toast("As duas senhas não são iguais.", "erro");
    try {
      await Api.trocarSenha(nova);
      $("#ms-nova").value = "";
      $("#ms-repete").value = "";
      toast("Senha trocada.");
    } catch (err) { toast(msgErro(err), "erro"); }
  });

  $("#btn-sair").addEventListener("click", async () => {
    if (desligarTempoReal) desligarTempoReal();
    await Api.logout();
    location.reload();
  });
  $("#btn-reset-demo").addEventListener("click", () => {
    if (confirm("Apagar todos os dados de demonstração deste navegador e voltar aos 5 itens de teste?")) {
      Api.resetar();
      location.reload();
    }
  });
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    if (!$("#modal-item").hidden) fecharItem();
    if (!$("#modal-pedido").hidden) fecharNovoPedido();
    if (!$("#modal-pagar").hidden) fecharPagamento();
  });

  iniciar();
})();
