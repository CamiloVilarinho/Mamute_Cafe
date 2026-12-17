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
    if (idsConhecidos) {
      for (const p of pedidosHoje) if (!idsConhecidos.has(p.id) && p.status === "recebido") novos.push(p.id);
    }
    idsConhecidos = new Set(pedidosHoje.map((p) => p.id));
    if (novos.length) {
      tocar();
      toast(novos.length === 1 ? "Novo pedido chegou!" : `${novos.length} novos pedidos!`);
    }
    desenharPedidos(new Set(novos));
  }

  const PROXIMO = {
    recebido: { status: "preparo", texto: "Iniciar preparo" },
    preparo: { status: "pronto", texto: "Pronto" },
    pronto: { status: "entregue", texto: "Entregue" },
  };

  function textoLocal(p) {
    if (p.tipo === "mesa") return "Mesa " + p.mesa;
    if (p.tipo === "balcao") return "Balcão";
    return "Viagem";
  }
  function localHtml(p) {
    return `<span class="pedido-local ${p.tipo === "mesa" ? "" : p.tipo}">${textoLocal(p)}</span>`;
  }
  function pagoHtml(p) {
    return `<button class="pago-btn ${p.pago ? "sim" : "nao"}" data-pago="${p.id}" title="Clique para alterar">${p.pago ? "✓ Pago" : "Não pago"}</button>`;
  }

  function cartaoPedido(p, destacar) {
    const min = minutosDesde(p.criado_em);
    const itensHtml = (p.pedido_itens || []).map((l) =>
      `<li><span class="q">${l.quantidade}×</span>${esc(l.nome)}${l.observacao ? `<span class="obs">${esc(l.observacao)}</span>` : ""}</li>`).join("");
    const prox = PROXIMO[p.status];
    return `
      <article class="pedido${destacar ? " novo" : ""}">
        <div class="pedido-topo">
          <span class="pedido-num">#${p.numero}</span>
          ${localHtml(p)}
        </div>
        <div class="pedido-cliente">${esc(p.cliente_nome)}</div>
        <div class="pedido-hora${min >= 15 && p.status !== "pronto" ? " atrasado" : ""}">${hora(p.criado_em)} · há ${min} min</div>
        <ul>${itensHtml}</ul>
        ${p.observacao ? `<div class="pedido-obs">📝 ${esc(p.observacao)}</div>` : ""}
        <div class="pedido-rodape">
          <strong>${dinheiro(p.total)}</strong>
          ${pagoHtml(p)}
        </div>
        <div class="pedido-rodape">
          <button class="btn pequeno claro" data-cancelar="${p.id}">Cancelar</button>
          ${prox ? `<button class="btn pequeno" data-status="${p.id}" data-para="${prox.status}">${prox.texto} →</button>` : ""}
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
            <td><button class="btn pequeno claro" data-reabrir="${p.id}">Reabrir</button></td>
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
    const pago = e.target.closest("[data-pago]");
    const canc = e.target.closest("[data-cancelar]");
    const reab = e.target.closest("[data-reabrir]");
    if (st) mudarPedido(Number(st.dataset.status), { status: st.dataset.para });
    else if (pago) {
      const p = pedidosHoje.find((x) => x.id === Number(pago.dataset.pago));
      if (p) mudarPedido(p.id, { pago: !p.pago });
    } else if (canc) {
      const p = pedidosHoje.find((x) => x.id === Number(canc.dataset.cancelar));
      if (p && confirm(`Cancelar o pedido #${p.numero} de ${p.cliente_nome}?`)) mudarPedido(p.id, { status: "cancelado" });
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
      if (!it) return "";
      total += it.preco * l.quantidade;
      return `<div class="np-linha"><div class="np-linha-topo"><span><strong>${l.quantidade}×</strong> ${esc(it.nome)}</span><span>${dinheiro(it.preco * l.quantidade)} ${npPasso(it.id)}</span></div>
        <input data-np-obs="${it.id}" maxlength="200" placeholder="Observação do item" value="${esc(l.observacao)}"></div>`;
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
  function abrirNovoPedido() {
    np = [];
    let opcoes = `<option value="balcao">Balcão</option><option value="viagem">Para viagem</option>`;
    for (let i = 1; i <= config.num_mesas; i++) opcoes += `<option value="mesa-${i}">Mesa ${i}</option>`;
    $("#np-local").innerHTML = opcoes;
    $("#np-nome").value = "";
    $("#np-obs").value = "";
    $("#np-pago").checked = false;
    $("#np-busca").value = "";
    npDesenharItens();
    npDesenharResumo();
    $("#modal-pedido").hidden = false;
    $("#np-nome").focus();
  }
  function fecharNovoPedido() { $("#modal-pedido").hidden = true; }

  $("#btn-add-pedido").addEventListener("click", async () => {
    try { await carregarCardapio(); } catch (_) { /* usa o que já tem */ }
    abrirNovoPedido();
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
    btn.textContent = "Lançando…";
    try {
      const r = await Api.fazerPedido({
        cliente_nome: nome, tipo, mesa, observacao: $("#np-obs").value.trim(),
        itens: np.map((l) => ({ item_id: l.item_id, quantidade: l.quantidade, observacao: (l.observacao || "").trim() })),
      });
      if ($("#np-pago").checked) await Api.atualizarPedido(r.pedido_id, { pago: true });
      fecharNovoPedido();
      toast(`Pedido #${r.numero} lançado.`);
      if (idsConhecidos) idsConhecidos.add(r.pedido_id); // não toca o som para o próprio pedido
      await carregarPedidos();
    } catch (err) {
      toast(msgErro(err), "erro");
    } finally {
      btn.disabled = false;
      btn.textContent = "Lançar pedido";
    }
  });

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
    const naoPagos = validos.filter((p) => !p.pago);
    const valorNaoPago = naoPagos.reduce((s, p) => s + Number(p.total), 0);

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
          <div class="kpi"><span>Não pagos</span><strong>${naoPagos.length} · ${dinheiro(valorNaoPago)}</strong></div>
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
    const linhas = [["Data", "Hora", "Número", "Cliente", "Tipo", "Mesa", "Itens", "Total", "Situação", "Pago"]];
    for (const p of relatorioAtual.pedidos) {
      linhas.push([
        U.data(p.criado_em), hora(p.criado_em), p.numero, p.cliente_nome,
        textoLocal(p).replace(/ \d+$/, ""), p.mesa || "",
        (p.pedido_itens || []).map((l) => `${l.quantidade}x ${l.nome}`).join(" | "),
        Number(p.total).toFixed(2).replace(".", ","), p.status, p.pago ? "Sim" : "Não",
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
  }
  $("#form-ajustes").addEventListener("submit", async (e) => {
    e.preventDefault();
    const num = parseInt($("#aj-mesas").value, 10);
    if (!(num >= 1 && num <= 200)) return toast("Número de mesas deve ser entre 1 e 200.", "erro");
    try {
      config = await Api.saveConfig({
        nome_loja: $("#aj-nome").value.trim() || "Mamute Café",
        num_mesas: num,
        aceitando_pedidos: $("#aj-aceitando").checked,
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
  });

  iniciar();
})();
