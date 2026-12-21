// Cardápio do cliente (tablet ou QR Code da mesa)
(function () {
  "use strict";
  const { $, $$, esc, dinheiro, toast, msgErro } = window.U;
  const Api = window.Api;

  // ---------- De onde o cliente está pedindo ----------
  // QR Code da mesa:     index.html?mesa=3   (mesa automática, só pede o nome)
  // Tablet do balcão:     index.html?balcao   (sem mesa, só o nome; limpa para o próximo cliente)
  // QR para viagem:       index.html?viagem
  // Sem nada no endereço: o cliente escolhe mesa ou viagem
  const params = new URLSearchParams(location.search);
  const local = (() => {
    const m = parseInt(params.get("mesa"), 10);
    if (m > 0) return { tipo: "mesa", mesa: m };
    if (params.has("balcao")) return { tipo: "balcao", mesa: null };
    if (params.has("viagem")) return { tipo: "viagem", mesa: null };
    return { tipo: null, mesa: null };
  })();
  // aparelho compartilhado: não guarda nome nem pedido anterior entre clientes
  const compartilhado = local.tipo === "balcao";
  const SEGUNDOS_RECOMECAR = 20;

  const CHAVE_CARRINHO = "mamute_carrinho_" + (local.mesa || local.tipo || "geral");
  const CHAVE_ULTIMO = "mamute_ultimo_pedido";
  const CHAVE_NOME = "mamute_nome";

  let config = { nome_loja: "Mamute Café", num_mesas: 6, aceitando_pedidos: true };
  let categorias = [];
  let itens = [];
  let carrinho = carregarCarrinho(); // [{item_id, quantidade, observacao}]
  let acompanhamento = null;
  let edicao = null; // { token, numero, nome, guardado } enquanto o cliente altera um pedido já enviado
  let pedidoAberto = null; // { token, nome } do pedido mostrado no acompanhamento

  // ---------- Carrinho ----------
  function carregarCarrinho() {
    try { return JSON.parse(localStorage.getItem(CHAVE_CARRINHO)) || []; } catch (_) { return []; }
  }
  function salvarCarrinho() {
    if (edicao) return; // alteração de pedido não mexe no carrinho guardado
    localStorage.setItem(CHAVE_CARRINHO, JSON.stringify(carrinho));
  }
  const itemPorId = (id) => itens.find((i) => i.id === id);
  const linhaDe = (id) => carrinho.find((l) => l.item_id === id);
  function qtdNoCarrinho(id) { const l = linhaDe(id); return l ? l.quantidade : 0; }

  function alterarQtd(id, delta) {
    let l = linhaDe(id);
    if (!l && delta > 0) { l = { item_id: id, quantidade: 0, observacao: "" }; carrinho.push(l); }
    if (!l) return;
    l.quantidade = Math.min(50, l.quantidade + delta);
    if (l.quantidade <= 0) carrinho = carrinho.filter((x) => x !== l);
    salvarCarrinho();
    atualizarTudo();
  }

  // linha que já estava no pedido mantém o preço de quando foi pedida
  function precoDa(l) {
    if (l.preco_unit != null) return Number(l.preco_unit);
    const it = itemPorId(l.item_id);
    return it ? Number(it.preco) : null;
  }
  function totais() {
    let qtd = 0, total = 0;
    for (const l of carrinho) {
      const preco = precoDa(l);
      if (preco == null) continue;
      qtd += l.quantidade;
      total += preco * l.quantidade;
    }
    return { qtd, total };
  }

  // ---------- Desenho do cardápio ----------
  function passoHtml(id) {
    const q = qtdNoCarrinho(id);
    if (!q) return `<button class="btn pequeno" data-mais="${id}">Adicionar</button>`;
    return `<div class="passo"><button data-menos="${id}" aria-label="Diminuir">−</button><span>${q}</span><button data-mais="${id}" aria-label="Aumentar">+</button></div>`;
  }

  function desenharCardapio() {
    const main = $("#cardapio");
    const nav = $("#categorias");
    const grupos = categorias
      .map((c) => ({ cat: c, itens: itens.filter((i) => i.categoria_id === c.id) }))
      .filter((g) => g.itens.length);
    const semCat = itens.filter((i) => !categorias.some((c) => c.id === i.categoria_id));
    if (semCat.length) grupos.push({ cat: { id: "outros", nome: "Outros" }, itens: semCat });

    if (!grupos.length) {
      main.innerHTML = `<p class="vazio">O cardápio ainda está vazio.</p>`;
      nav.innerHTML = "";
      return;
    }
    nav.innerHTML = grupos.map((g, i) =>
      `<button class="chip${i === 0 ? " ativo" : ""}" data-ir="${g.cat.id}">${esc(g.cat.nome)}</button>`).join("");

    main.innerHTML = grupos.map((g) => `
      <section class="secao" id="cat-${g.cat.id}">
        <h2>${esc(g.cat.nome)}</h2>
        <div class="grade">
          ${g.itens.map((it) => `
            <article class="item${it.disponivel ? "" : " esgotado"}">
              ${it.foto_url
                ? `<img class="item-foto" src="${esc(it.foto_url)}" alt="${esc(it.nome)}" loading="lazy">`
                : `<div class="item-foto foto-vazia" role="img" aria-label="Sem foto"></div>`}
              <div class="item-corpo">
                <h3 class="item-nome">${esc(it.nome)}</h3>
                <p class="item-desc">${esc(it.descricao)}</p>
                ${it.ingredientes ? `<p class="item-ingr"><strong>Ingredientes:</strong> ${esc(it.ingredientes)}</p>` : ""}
                <div class="item-rodape">
                  <span class="preco">${dinheiro(it.preco)}</span>
                  <span data-passo="${it.id}">${it.disponivel ? passoHtml(it.id) : `<span class="etiqueta-esgotado">Esgotado</span>`}</span>
                </div>
              </div>
            </article>`).join("")}
        </div>
      </section>`).join("");
  }

  function atualizarPassos() {
    $$("[data-passo]").forEach((el) => {
      const id = Number(el.dataset.passo);
      const it = itemPorId(id);
      if (it && it.disponivel) el.innerHTML = passoHtml(id);
    });
  }

  function atualizarBarra() {
    const { qtd, total } = totais();
    $("#barra-carrinho").hidden = qtd === 0;
    $("#qtd-carrinho").textContent = qtd;
    $("#total-carrinho").textContent = dinheiro(total);
    $("#total-modal").textContent = dinheiro(total);
  }

  function desenharCarrinho() {
    const el = $("#linhas-carrinho");
    if (!carrinho.length) {
      el.innerHTML = `<p class="vazio">Seu pedido está vazio.</p>`;
      return;
    }
    el.innerHTML = carrinho.map((l) => {
      const it = itemPorId(l.item_id);
      const preco = precoDa(l);
      if (preco == null) return "";
      return `
        <div class="linha-carrinho">
          <div class="linha-topo">
            <div>
              <div class="linha-nome">${esc(l.nome || it.nome)}</div>
              <div class="linha-preco">${dinheiro(preco)} cada · ${dinheiro(preco * l.quantidade)}</div>
            </div>
            ${passoHtml(l.item_id)}
          </div>
          <input class="linha-obs" data-obs="${l.item_id}" maxlength="200"
                 placeholder="Observação (ex.: sem açúcar)" value="${esc(l.observacao)}">
        </div>`;
    }).join("");
  }

  function atualizarTudo() {
    atualizarPassos();
    atualizarBarra();
    if (!$("#modal-carrinho").hidden) desenharCarrinho();
  }

  function textoLocal() {
    if (local.tipo === "mesa") return `Mesa ${local.mesa}`;
    if (local.tipo === "viagem") return "Para viagem";
    if (local.tipo === "balcao") return "Pedido no balcão";
    return "";
  }

  // ---------- Formulário do pedido ----------
  function prepararFormulario() {
    const sel = $("#mesa-select");
    let opcoes = "";
    for (let i = 1; i <= config.num_mesas; i++) opcoes += `<option value="${i}">Mesa ${i}</option>`;
    sel.innerHTML = opcoes;
    if (local.mesa && local.mesa <= config.num_mesas) sel.value = String(local.mesa);

    const tipoInicial = local.tipo || "mesa";
    $$("input[name=tipo]").forEach((r) => { r.checked = r.value === tipoInicial; });
    // mesa do QR Code, balcão e viagem já vêm definidos: o cliente só informa o nome
    $(".onde").hidden = !!local.tipo;
    atualizarSelectMesa();
    if (!$("#cliente-nome").value) $("#cliente-nome").value = compartilhado ? "" : (localStorage.getItem(CHAVE_NOME) || "");
  }
  function atualizarSelectMesa() {
    const tipo = ($("input[name=tipo]:checked") || {}).value;
    $("#mesa-select").hidden = tipo !== "mesa";
  }

  async function enviarPedido(ev) {
    ev.preventDefault();
    if (edicao) return salvarAlteracao();
    const nome = $("#cliente-nome").value.trim();
    if (!nome) {
      toast("Por favor, informe seu nome.", "erro");
      $("#cliente-nome").focus();
      return;
    }
    if (!carrinho.length) { toast("Seu pedido está vazio.", "erro"); return; }
    const tipo = local.tipo || ($("input[name=tipo]:checked") || {}).value;
    if (!tipo) { toast("Escolha se é na mesa ou para viagem.", "erro"); return; }
    const mesa = tipo === "mesa" ? (local.mesa || Number($("#mesa-select").value)) : null;

    const btn = $("#btn-enviar");
    btn.disabled = true;
    btn.textContent = "Enviando…";
    try {
      const r = await Api.fazerPedido({
        cliente_nome: nome,
        tipo,
        mesa,
        observacao: $("#obs-geral").value.trim(),
        itens: carrinho.map((l) => ({ item_id: l.item_id, quantidade: l.quantidade, observacao: (l.observacao || "").trim() })),
      });
      if (!compartilhado) {
        localStorage.setItem(CHAVE_NOME, nome);
        localStorage.setItem(CHAVE_ULTIMO, JSON.stringify({ token: r.token, numero: r.numero, nome, quando: Date.now() }));
      }
      carrinho = [];
      salvarCarrinho();
      $("#obs-geral").value = "";
      if (compartilhado) $("#cliente-nome").value = "";
      fecharModal($("#modal-carrinho"));
      atualizarTudo();
      abrirAcompanhamento(r.token, { numero: r.numero, status: "recebido", total: r.total }, nome);
    } catch (e) {
      toast(msgErro(e), "erro");
      if (/disponível/.test(e.message || "")) carregarCardapio();
    } finally {
      btn.disabled = false;
      btn.textContent = "Enviar pedido";
    }
  }

  // ---------- Acompanhar pedido ----------
  const ORDEM = ["recebido", "preparo", "pronto", "entregue"];
  const FRASES = {
    recebido: "Recebemos seu pedido e ele já está na fila.",
    preparo: "Seu pedido está sendo preparado.",
    pronto: "Seu pedido está pronto!",
    entregue: "Pedido entregue. Bom apetite!",
    cancelado: "",
  };

  function mostrarStatus(info, nome) {
    $("#conf-numero").textContent = info.numero;
    $("#conf-total").textContent = dinheiro(info.total);
    const idx = ORDEM.indexOf(info.status);
    $$("#conf-etapas li").forEach((li, i) => li.classList.toggle("feito", idx >= 0 && i <= idx));
    $("#conf-etapas").hidden = info.status === "cancelado";
    $("#conf-cancelado").hidden = info.status !== "cancelado";
    $("#titulo-confirmacao").textContent = info.status === "recebido" ? "Pedido enviado!" : "Seu pedido";
    $("#conf-texto").textContent = (nome ? `${nome}, ` : "") + (FRASES[info.status] || "");
    // até quando o cliente pode alterar é definido no caixa (Ajustes)
    const ate = config.cliente_edita_ate || "recebido";
    const podeAlterar = ate === "pronto" ? ["recebido", "preparo", "pronto"].includes(info.status) : ate === "recebido" && info.status === "recebido";
    $("#btn-alterar").hidden = compartilhado || !podeAlterar;
  }

  // ---------- Alterar pedido já enviado ----------
  async function iniciarAlteracao() {
    if (!pedidoAberto) return;
    const btn = $("#btn-alterar");
    btn.disabled = true;
    try {
      const d = await Api.detalhesPedido(pedidoAberto.token);
      if (!d) return toast("Não foi possível abrir o pedido. Fale com nossa equipe no caixa.", "erro");
      if (!d.pode_alterar) return toast("Este pedido não pode mais ser alterado por aqui. Fale com nossa equipe no caixa.", "erro");
      const linhas = [];
      for (const l of d.itens) {
        const chave = l.item_id || -l.pedido_item_id;
        const ja = linhas.find((x) => x.item_id === chave);
        if (ja) { ja.quantidade += l.quantidade; continue; }
        linhas.push({ item_id: chave, pedido_item_id: l.pedido_item_id, preco_unit: Number(l.preco_unit), nome: l.nome, quantidade: l.quantidade, observacao: l.observacao || "" });
      }
      edicao = { token: pedidoAberto.token, numero: d.numero, nome: pedidoAberto.nome, guardado: carrinho };
      carrinho = linhas;
      $("#obs-geral").value = d.observacao || "";
      fecharModal($("#modal-confirmacao"));
      mostrarModoEdicao();
      atualizarTudo();
      desenharCarrinho();
      abrirModal($("#modal-carrinho"));
    } catch (e) {
      toast(msgErro(e), "erro");
    } finally {
      btn.disabled = false;
    }
  }
  function mostrarModoEdicao() {
    $("#faixa-editando").hidden = !edicao;
    if (edicao) $("#texto-editando").textContent = `Alterando o pedido nº ${edicao.numero}. Adicione ou tire itens e toque em "Salvar alterações".`;
    $("#titulo-carrinho").textContent = edicao ? `Alterar pedido nº ${edicao.numero}` : "Seu pedido";
    $("#btn-enviar").textContent = edicao ? "Salvar alterações" : "Enviar pedido";
    $("#campo-nome").hidden = !!edicao;
    if (edicao) $(".onde").hidden = true; else prepararFormulario();
    $("#btn-enviar").disabled = !edicao && !config.aceitando_pedidos;
  }
  function sairDaAlteracao() {
    if (!edicao) return;
    carrinho = edicao.guardado;
    edicao = null;
    $("#obs-geral").value = "";
    mostrarModoEdicao();
    atualizarTudo();
  }
  async function salvarAlteracao() {
    if (!carrinho.length) {
      toast("O pedido precisa ter pelo menos um item. Para desistir de tudo, fale com nossa equipe no caixa.", "erro");
      return;
    }
    const btn = $("#btn-enviar");
    btn.disabled = true;
    btn.textContent = "Salvando…";
    const { token, nome } = edicao;
    try {
      await Api.alterarPedidoCliente(token,
        carrinho.map((l) => ({
          pedido_item_id: l.pedido_item_id || null, item_id: l.item_id > 0 ? l.item_id : null,
          quantidade: l.quantidade, observacao: (l.observacao || "").trim(),
        })),
        $("#obs-geral").value.trim());
      fecharModal($("#modal-carrinho"));
      sairDaAlteracao();
      toast("Pedido alterado!");
      abrirAcompanhamento(token, null, nome);
    } catch (e) {
      toast(msgErro(e), "erro");
      if (/disponível|esgotado/.test(e.message || "")) carregarCardapio();
    } finally {
      btn.disabled = false;
      btn.textContent = edicao ? "Salvar alterações" : "Enviar pedido";
    }
  }

  function abrirAcompanhamento(token, info, nome) {
    pedidoAberto = { token, nome };
    $("#btn-alterar").hidden = true;
    abrirModal($("#modal-confirmacao"));
    if (info) mostrarStatus(info, nome);
    clearInterval(acompanhamento);
    const consultar = async () => {
      try {
        const r = await Api.consultarPedido(token);
        if (r) mostrarStatus(r, nome);
        if (r && (r.status === "entregue" || r.status === "cancelado")) clearInterval(acompanhamento);
      } catch (_) { /* tenta de novo no próximo ciclo */ }
    };
    if (compartilhado) {
      // tablet do balcão: mostra o número e volta ao cardápio para o próximo cliente
      $("#conf-etapas").hidden = true;
      $("#conf-texto").textContent = `${nome}, guarde o número do seu pedido. Vamos chamar pelo seu nome quando estiver pronto.`;
      let falta = SEGUNDOS_RECOMECAR;
      const btn = $("#btn-novo-pedido");
      btn.textContent = `Novo pedido (${falta})`;
      acompanhamento = setInterval(() => {
        falta--;
        btn.textContent = `Novo pedido (${falta})`;
        if (falta <= 0) btn.click();
      }, 1000);
      return;
    }
    consultar();
    acompanhamento = setInterval(consultar, 10000);
  }

  function verificarUltimoPedido() {
    if (compartilhado) return;
    let ult = null;
    try { ult = JSON.parse(localStorage.getItem(CHAVE_ULTIMO)); } catch (_) { /* nada */ }
    // mostra o atalho só por 4 horas
    if (!ult || Date.now() - ult.quando > 4 * 3600 * 1000) { $("#faixa-acompanhar").hidden = true; return; }
    $("#faixa-acompanhar").hidden = false;
    $("#btn-acompanhar").textContent = `Acompanhar meu pedido nº ${ult.numero}`;
    $("#btn-acompanhar").onclick = () => abrirAcompanhamento(ult.token, null, ult.nome);
  }

  // ---------- Modais ----------
  function abrirModal(m) { m.hidden = false; document.body.style.overflow = "hidden"; }
  function fecharModal(m) {
    m.hidden = true;
    document.body.style.overflow = "";
    if (m.id === "modal-confirmacao") { clearInterval(acompanhamento); verificarUltimoPedido(); }
  }

  // ---------- Eventos ----------
  document.addEventListener("click", (e) => {
    const mais = e.target.closest("[data-mais]");
    const menos = e.target.closest("[data-menos]");
    const ir = e.target.closest("[data-ir]");
    if (mais) alterarQtd(Number(mais.dataset.mais), 1);
    else if (menos) alterarQtd(Number(menos.dataset.menos), -1);
    else if (ir) {
      $$(".chip").forEach((c) => c.classList.toggle("ativo", c === ir));
      const alvo = document.getElementById("cat-" + ir.dataset.ir);
      if (alvo) alvo.scrollIntoView({ behavior: "smooth", block: "start" });
    } else if (e.target.matches("[data-fechar]") || e.target.classList.contains("modal-fundo")) {
      fecharModal(e.target.closest(".modal-fundo"));
    }
  });
  document.addEventListener("input", (e) => {
    if (e.target.matches("[data-obs]")) {
      const l = linhaDe(Number(e.target.dataset.obs));
      if (l) { l.observacao = e.target.value; salvarCarrinho(); }
    }
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") $$(".modal-fundo").forEach((m) => { if (!m.hidden) fecharModal(m); });
  });
  $("#btn-ver-carrinho").addEventListener("click", () => {
    desenharCarrinho();
    abrirModal($("#modal-carrinho"));
  });
  $$("input[name=tipo]").forEach((r) => r.addEventListener("change", atualizarSelectMesa));
  $("#form-pedido").addEventListener("submit", enviarPedido);
  $("#btn-alterar").addEventListener("click", iniciarAlteracao);
  $("#btn-sair-edicao").addEventListener("click", sairDaAlteracao);
  $("#btn-novo-pedido").addEventListener("click", () => {
    fecharModal($("#modal-confirmacao"));
    $("#btn-novo-pedido").textContent = "Fazer outro pedido";
    window.scrollTo({ top: 0, behavior: "smooth" });
  });

  // ---------- Tablet do balcão: limpa tudo após 2 minutos sem uso ----------
  if (compartilhado) {
    let ultimoToque = Date.now();
    ["pointerdown", "keydown", "input"].forEach((ev) =>
      document.addEventListener(ev, () => { ultimoToque = Date.now(); }, true));
    setInterval(() => {
      const temAlgo = carrinho.length || $("#cliente-nome").value || !$("#modal-carrinho").hidden;
      if (temAlgo && Date.now() - ultimoToque > 2 * 60 * 1000) {
        carrinho = [];
        salvarCarrinho();
        $("#cliente-nome").value = "";
        $("#obs-geral").value = "";
        $$(".modal-fundo").forEach((m) => { if (!m.hidden) fecharModal(m); });
        atualizarTudo();
        window.scrollTo({ top: 0 });
      }
    }, 10000);
  }

  // ---------- Início ----------
  async function carregarCardapio() {
    [config, categorias, itens] = await Promise.all([Api.getConfig(), Api.listCategorias(), Api.listItens()]);
    // remove do carrinho o que não existe mais ou esgotou
    // (na alteração, o que já estava no pedido continua, mesmo esgotado)
    carrinho = carrinho.filter((l) => { const it = itemPorId(l.item_id); return l.pedido_item_id || (it && it.disponivel); });
    salvarCarrinho();
    $("#nome-loja").textContent = config.nome_loja;
    document.title = `${config.nome_loja} - Cardápio`;
    $("#faixa-fechado").hidden = !!config.aceitando_pedidos;
    $("#btn-enviar").disabled = !edicao && !config.aceitando_pedidos;
    desenharCardapio();
    if (!edicao) prepararFormulario();
    atualizarBarra();
  }

  async function iniciar() {
    U.avisoDemo();
    $("#local-atual").textContent = textoLocal();
    verificarUltimoPedido();
    try {
      await carregarCardapio();
    } catch (e) {
      $("#cardapio").innerHTML = `<p class="vazio">Não foi possível carregar o cardápio. Verifique a internet e recarregue a página.</p>`;
      console.error(e);
    }
    // atualiza preços/esgotados de tempos em tempos (tablet fica aberto o dia todo)
    setInterval(() => { if ($("#modal-carrinho").hidden) carregarCardapio().catch(() => {}); }, 5 * 60 * 1000);
  }

  iniciar();
})();
