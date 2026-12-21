// Camada de dados do Mamute Café.
// Usa o Supabase quando config.js está preenchido; senão usa o modo
// demonstração (dados guardados no navegador).
(function () {
  "use strict";

  const cfg = window.MAMUTE_CONFIG || {};
  const usarSupabase = !!(cfg.SUPABASE_URL && cfg.SUPABASE_KEY);

  function erro(msg) {
    const e = new Error(msg);
    e.amigavel = true;
    return e;
  }

  // Converte erros do Supabase em mensagens em português
  function traduzErro(e) {
    if (!e) return e;
    const msg = e.message || String(e);
    if (/Failed to fetch|NetworkError|network/i.test(msg)) {
      return erro("Sem conexão com a internet. Verifique e tente de novo.");
    }
    if (/Invalid login credentials/i.test(msg)) return erro("E-mail ou senha incorretos.");
    if (/already registered|already been registered|already exists/i.test(msg)) return erro("Este e-mail já tem cadastro. Use outro e-mail.");
    if (/signups? not allowed|signup.*disabled/i.test(msg)) {
      return erro("O Supabase está bloqueando novos usuários. Ative \"Allow new users to sign up\" em Authentication > Sign In / Providers.");
    }
    if (/rate limit/i.test(msg)) {
      return erro("O Supabase limitou o envio de e-mails. Desligue \"Confirm email\" em Authentication > Sign In / Providers > Email e tente de novo.");
    }
    if (/Password should be at least|weak.?password/i.test(msg)) return erro("A senha precisa ter pelo menos 6 caracteres.");
    if (/invalid.*email|email.*invalid/i.test(msg)) return erro("E-mail inválido.");
    if (/same.*password|different from the old/i.test(msg)) return erro("A nova senha precisa ser diferente da atual.");
    if (/Email not confirmed/i.test(msg)) return erro("Este e-mail ainda não foi confirmado no Supabase.");
    if (/row-level security|permission denied/i.test(msg)) {
      return erro("Sem permissão. Confira se este e-mail está liberado como administrador.");
    }
    return erro(msg);
  }

  const AVISO_SCRIPT_EDITAR = "O banco ainda não tem a parte de alterar pedidos. Rode de novo o arquivo supabase/schema.sql no SQL Editor do Supabase.";
  const AVISO_SCRIPT = "O banco ainda não tem a parte de pagamentos. Rode de novo o arquivo supabase/schema.sql no SQL Editor do Supabase.";

  // ------------------------------------------------------------------
  // Supabase
  // ------------------------------------------------------------------
  function criarSupabase() {
    const sb = window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_KEY, {
      auth: { persistSession: true, autoRefreshToken: true },
    });

    async function run(promise) {
      const { data, error } = await promise;
      if (error) throw traduzErro(error);
      return data;
    }

    function caminhoDaFoto(url) {
      if (!url) return null;
      const marca = "/storage/v1/object/public/fotos/";
      const i = url.indexOf(marca);
      return i >= 0 ? decodeURIComponent(url.slice(i + marca.length)) : null;
    }

    return {
      modo: "supabase",

      async getConfig() {
        return run(sb.from("configuracoes").select("*").eq("id", 1).single());
      },
      async saveConfig(patch) {
        return run(sb.from("configuracoes").update(patch).eq("id", 1).select().single());
      },

      async listCategorias() {
        return run(sb.from("categorias").select("*").order("ordem").order("id"));
      },
      async saveCategoria(c) {
        const dados = { nome: c.nome, ordem: c.ordem || 0 };
        if (c.id) return run(sb.from("categorias").update(dados).eq("id", c.id).select().single());
        return run(sb.from("categorias").insert(dados).select().single());
      },
      async deleteCategoria(id) {
        return run(sb.from("categorias").delete().eq("id", id));
      },

      async listItens() {
        return run(sb.from("itens").select("*").order("ordem").order("nome"));
      },
      async saveItem(it) {
        const dados = {
          nome: it.nome,
          descricao: it.descricao || "",
          ingredientes: it.ingredientes || "",
          preco: it.preco,
          categoria_id: it.categoria_id || null,
          foto_url: it.foto_url || null,
          disponivel: it.disponivel !== false,
          ordem: it.ordem || 0,
        };
        if (it.id) return run(sb.from("itens").update(dados).eq("id", it.id).select().single());
        return run(sb.from("itens").insert(dados).select().single());
      },
      async setDisponivel(id, disponivel) {
        return run(sb.from("itens").update({ disponivel }).eq("id", id));
      },
      async deleteItem(item) {
        await run(sb.from("itens").delete().eq("id", item.id));
        await this.apagarFoto(item.foto_url);
      },
      async uploadFoto(blob) {
        const nome = `itens/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.jpg`;
        await run(sb.storage.from("fotos").upload(nome, blob, { contentType: "image/jpeg", upsert: false }));
        return sb.storage.from("fotos").getPublicUrl(nome).data.publicUrl;
      },
      async apagarFoto(url) {
        const caminho = caminhoDaFoto(url);
        if (caminho) {
          try { await sb.storage.from("fotos").remove([caminho]); } catch (_) { /* ignora */ }
        }
      },

      async fazerPedido(p) {
        const data = await run(sb.rpc("fazer_pedido", {
          p_cliente_nome: p.cliente_nome,
          p_tipo: p.tipo,
          p_mesa: p.tipo === "mesa" ? p.mesa : null,
          p_observacao: p.observacao || "",
          p_itens: p.itens,
        }));
        return Array.isArray(data) ? data[0] : data;
      },
      async consultarPedido(token) {
        const data = await run(sb.rpc("consultar_pedido", { p_token: token }));
        return (Array.isArray(data) ? data[0] : data) || null;
      },
      async detalhesPedido(token) {
        try {
          return await run(sb.rpc("detalhes_pedido", { p_token: token }));
        } catch (e) {
          if (/detalhes_pedido/i.test(e.message)) return null; // banco ainda sem a função
          throw e;
        }
      },
      async alterarPedidoCliente(token, itens, observacao) {
        return run(sb.rpc("alterar_pedido_cliente", { p_token: token, p_itens: itens, p_observacao: observacao || "" }));
      },
      async alterarPedidoCaixa(p) {
        try {
          return await run(sb.rpc("alterar_pedido_caixa", {
            p_pedido_id: p.id, p_itens: p.itens, p_observacao: p.observacao || "",
            p_cliente_nome: p.cliente_nome, p_tipo: p.tipo, p_mesa: p.tipo === "mesa" ? p.mesa : null,
          }));
        } catch (e) {
          if (/alterar_pedido_caixa/i.test(e.message)) throw erro(AVISO_SCRIPT_EDITAR);
          throw e;
        }
      },

      // null = ainda não sabemos; false = o script de pagamentos não foi rodado no banco
      pagamentosNoBanco: null,

      async listPedidos(desdeISO, ateISO) {
        const COM_PAGAMENTOS = "*, pedido_itens(*), pagamento_pedidos(valor, pagamentos(id, pagante, valor, modo, criado_em, " +
          "pagamento_formas(forma, valor, recebido, troco), pagamento_itens(pedido_item_id, quantidade)))";
        const buscar = async (campos) => {
          // busca em páginas para relatórios longos
          const todos = [];
          const passo = 1000;
          for (let de = 0; ; de += passo) {
            let q = sb.from("pedidos").select(campos).gte("criado_em", desdeISO);
            if (ateISO) q = q.lt("criado_em", ateISO);
            const { data, error } = await q.order("criado_em").range(de, de + passo - 1);
            if (error) throw error;
            todos.push(...data);
            if (data.length < passo) break;
          }
          return todos;
        };
        if (this.pagamentosNoBanco !== false) {
          try {
            const r = await buscar(COM_PAGAMENTOS);
            this.pagamentosNoBanco = true;
            return r;
          } catch (e) {
            // banco ainda sem as tabelas de pagamento: segue funcionando sem elas
            if (!/pagamento/i.test((e && (e.message + " " + (e.details || "") + " " + (e.hint || ""))) || "")) throw traduzErro(e);
            this.pagamentosNoBanco = false;
          }
        }
        try { return await buscar("*, pedido_itens(*)"); } catch (e) { throw traduzErro(e); }
      },
      async atualizarPedido(id, patch) {
        return run(sb.from("pedidos").update(patch).eq("id", id));
      },
      async registrarPagamento(pg) {
        if (this.pagamentosNoBanco === false) throw erro(AVISO_SCRIPT);
        try {
          return await run(sb.rpc("registrar_pagamento", {
            p_pedidos: pg.pedidos,
            p_modo: pg.modo,
            p_valor: pg.modo === "valor" ? pg.valor : null,
            p_itens: pg.modo === "itens" ? pg.itens : null,
            p_formas: pg.formas,
            p_pagante: pg.pagante || "",
          }));
        } catch (e) {
          if (/registrar_pagamento/i.test(e.message)) throw erro(AVISO_SCRIPT);
          throw e;
        }
      },
      async estornarPagamento(id) {
        return run(sb.rpc("estornar_pagamento", { p_pagamento_id: id }));
      },
      onPedidos(cb) {
        const canal = sb
          .channel("pedidos-caixa")
          .on("postgres_changes", { event: "*", schema: "public", table: "pedidos" },
            (ev) => cb({ tipo: ev.eventType, pedido: ev.new }))
          .subscribe();
        return () => sb.removeChannel(canal);
      },

      async login(email, senha) {
        await run(sb.auth.signInWithPassword({ email, password: senha }));
        if (!(await this.isAdmin())) {
          await sb.auth.signOut();
          throw erro("Este e-mail não está liberado como administrador do caixa.");
        }
      },
      async logout() {
        await sb.auth.signOut();
      },
      async sessao() {
        const { data } = await sb.auth.getSession();
        return data.session ? { email: data.session.user.email } : null;
      },
      async isAdmin() {
        return !!(await run(sb.rpc("is_admin")));
      },

      // ----- usuários do caixa -----
      async listarUsuarios() {
        return run(sb.rpc("listar_usuarios"));
      },
      async criarUsuario(email, senha) {
        // cliente separado para não trocar a sessão de quem está logado
        const temp = window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_KEY, {
          auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, storageKey: "mamute-novo-usuario" },
        });
        const data = await run(temp.auth.signUp({ email, password: senha }));
        const user = data && data.user;
        if (!user || (Array.isArray(user.identities) && user.identities.length === 0)) {
          throw erro("Este e-mail já tem cadastro. Use outro e-mail.");
        }
        try { await temp.auth.signOut(); } catch (_) { /* ignora */ }
        await run(sb.rpc("adicionar_usuario", { p_user_id: user.id }));
      },
      async removerUsuario(userId) {
        return run(sb.rpc("remover_usuario", { p_user_id: userId }));
      },
      async trocarSenha(nova) {
        return run(sb.auth.updateUser({ password: nova }));
      },
    };
  }

  // ------------------------------------------------------------------
  // Modo demonstração (localStorage + aviso entre abas do navegador)
  // ------------------------------------------------------------------
  function criarDemo() {
    const CHAVE = "mamute_demo_v2";
    const canal = "BroadcastChannel" in window ? new BroadcastChannel("mamute_demo") : null;
    const ouvintes = new Set();

    function semente() {
      const agora = new Date().toISOString();
      return {
        seq: { categorias: 5, itens: 5, pedidos: 0, pedido_itens: 0 },
        configuracoes: { id: 1, nome_loja: "Mamute Café", num_mesas: 6, aceitando_pedidos: true, cliente_edita_ate: "recebido" },
        categorias: [
          { id: 1, nome: "Cafés", ordem: 1 },
          { id: 2, nome: "Chás", ordem: 2 },
          { id: 3, nome: "Sucos", ordem: 3 },
          { id: 4, nome: "Salgados", ordem: 4 },
          { id: 5, nome: "Doces e tortas", ordem: 5 },
        ],
        itens: [
          { id: 1, categoria_id: 1, nome: "Espresso", descricao: "Café espresso curto, feito na hora.", ingredientes: "Café 100% arábica", preco: 6, foto_url: null, disponivel: true, ordem: 1, criado_em: agora },
          { id: 2, categoria_id: 2, nome: "Chá de camomila", descricao: "Chá quente de camomila, servido em xícara.", ingredientes: "Flores de camomila e água", preco: 7, foto_url: null, disponivel: true, ordem: 1, criado_em: agora },
          { id: 3, categoria_id: 3, nome: "Suco de laranja", descricao: "Suco natural de laranja, 300 ml.", ingredientes: "Laranja (sem açúcar)", preco: 9, foto_url: null, disponivel: true, ordem: 1, criado_em: agora },
          { id: 4, categoria_id: 4, nome: "Pão de queijo", descricao: "Porção com 3 pães de queijo quentinhos.", ingredientes: "Polvilho, queijo, ovos, leite e óleo", preco: 5.5, foto_url: null, disponivel: true, ordem: 1, criado_em: agora },
          { id: 5, categoria_id: 5, nome: "Torta de limão", descricao: "Fatia de torta de limão com merengue.", ingredientes: "Massa de biscoito, leite condensado, limão, creme de leite, claras e açúcar", preco: 12, foto_url: null, disponivel: true, ordem: 1, criado_em: agora },
        ],
        pedidos: [],
      };
    }

    function ler() {
      try {
        const bruto = localStorage.getItem(CHAVE);
        if (bruto) return JSON.parse(bruto);
      } catch (_) { /* recomeça */ }
      const db = semente();
      gravar(db);
      return db;
    }
    function gravar(db) {
      try {
        localStorage.setItem(CHAVE, JSON.stringify(db));
      } catch (_) {
        throw erro("Memória do navegador cheia (modo demonstração). Use fotos menores.");
      }
    }
    function avisar(tipo, pedido) {
      const ev = { tipo, pedido };
      ouvintes.forEach((cb) => cb(ev));
      if (canal) canal.postMessage(ev);
    }
    if (canal) canal.onmessage = (m) => ouvintes.forEach((cb) => cb(m.data));
    // outras abas sem BroadcastChannel
    window.addEventListener("storage", (e) => {
      if (e.key === CHAVE && !canal) ouvintes.forEach((cb) => cb({ tipo: "UPDATE", pedido: null }));
    });

    const espera = (v) => new Promise((r) => setTimeout(() => r(v), 120));
    const copia = (v) => JSON.parse(JSON.stringify(v));
    const ordenar = (a, b) => (a.ordem || 0) - (b.ordem || 0) || String(a.nome).localeCompare(b.nome) || a.id - b.id;
    const diaSP = (d) => new Date(d).toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });

    return {
      modo: "demo",

      async getConfig() { return espera(copia({ cliente_edita_ate: "recebido", ...ler().configuracoes })); },
      async saveConfig(patch) {
        const db = ler();
        Object.assign(db.configuracoes, patch);
        gravar(db);
        return espera(copia(db.configuracoes));
      },

      async listCategorias() { return espera(copia(ler().categorias.sort(ordenar))); },
      async saveCategoria(c) {
        const db = ler();
        let reg = c.id && db.categorias.find((x) => x.id === c.id);
        if (reg) Object.assign(reg, { nome: c.nome, ordem: c.ordem || 0 });
        else { reg = { id: ++db.seq.categorias, nome: c.nome, ordem: c.ordem || 0 }; db.categorias.push(reg); }
        gravar(db);
        return espera(copia(reg));
      },
      async deleteCategoria(id) {
        const db = ler();
        db.categorias = db.categorias.filter((c) => c.id !== id);
        db.itens.forEach((i) => { if (i.categoria_id === id) i.categoria_id = null; });
        gravar(db);
        return espera();
      },

      async listItens() { return espera(copia(ler().itens.sort(ordenar))); },
      async saveItem(it) {
        const db = ler();
        const dados = {
          nome: it.nome, descricao: it.descricao || "", ingredientes: it.ingredientes || "", preco: Number(it.preco),
          categoria_id: it.categoria_id || null, foto_url: it.foto_url || null,
          disponivel: it.disponivel !== false, ordem: it.ordem || 0,
        };
        let reg = it.id && db.itens.find((x) => x.id === it.id);
        if (reg) Object.assign(reg, dados);
        else { reg = { id: ++db.seq.itens, criado_em: new Date().toISOString(), ...dados }; db.itens.push(reg); }
        gravar(db);
        return espera(copia(reg));
      },
      async setDisponivel(id, disponivel) {
        const db = ler();
        const reg = db.itens.find((x) => x.id === id);
        if (reg) reg.disponivel = disponivel;
        gravar(db);
        return espera();
      },
      async deleteItem(item) {
        const db = ler();
        db.itens = db.itens.filter((i) => i.id !== item.id);
        gravar(db);
        return espera();
      },
      async uploadFoto(blob) {
        return new Promise((res, rej) => {
          const fr = new FileReader();
          fr.onload = () => res(fr.result);
          fr.onerror = () => rej(erro("Não foi possível ler a foto."));
          fr.readAsDataURL(blob);
        });
      },
      async apagarFoto() {},

      async fazerPedido(p) {
        const db = ler();
        const cfgLoja = db.configuracoes;
        const nome = String(p.cliente_nome || "").trim();
        if (!cfgLoja.aceitando_pedidos && !sessionStorage.getItem("mamute_demo_login")) throw erro("No momento não estamos aceitando pedidos pelo sistema.");
        if (!nome || nome.length > 60) throw erro("Informe seu nome (até 60 letras).");
        if (!["mesa", "balcao", "viagem"].includes(p.tipo)) throw erro("Tipo de pedido inválido.");
        if (p.tipo === "mesa" && !(p.mesa >= 1 && p.mesa <= cfgLoja.num_mesas)) throw erro("Mesa inválida.");
        if (!Array.isArray(p.itens) || !p.itens.length) throw erro("O pedido precisa ter itens.");

        const hoje = diaSP(Date.now());
        const numero = db.pedidos.filter((x) => diaSP(x.criado_em) === hoje)
          .reduce((m, x) => Math.max(m, x.numero), 0) + 1;
        const pedido = {
          id: ++db.seq.pedidos,
          token: (crypto.randomUUID ? crypto.randomUUID() : String(Math.random()).slice(2)),
          numero, cliente_nome: nome, tipo: p.tipo, mesa: p.tipo === "mesa" ? p.mesa : null,
          observacao: String(p.observacao || "").trim().slice(0, 300),
          status: "recebido", pago: false, total: 0,
          criado_em: new Date().toISOString(), atualizado_em: new Date().toISOString(),
          pedido_itens: [],
        };
        for (const linha of p.itens) {
          const it = db.itens.find((x) => x.id === linha.item_id);
          if (!it || !it.disponivel) throw erro("Um dos itens não está mais disponível. Atualize o cardápio.");
          const qtd = Number(linha.quantidade);
          if (!(qtd >= 1 && qtd <= 50)) throw erro("Quantidade inválida.");
          pedido.pedido_itens.push({
            id: ++db.seq.pedido_itens, pedido_id: pedido.id, item_id: it.id, nome: it.nome,
            preco_unit: it.preco, quantidade: qtd, observacao: String(linha.observacao || "").trim().slice(0, 200),
          });
          pedido.total += it.preco * qtd;
        }
        pedido.total = Math.round(pedido.total * 100) / 100;
        db.pedidos.push(pedido);
        gravar(db);
        avisar("INSERT", copia(pedido));
        return espera({ pedido_id: pedido.id, numero, token: pedido.token, total: pedido.total });
      },
      async consultarPedido(token) {
        const p = ler().pedidos.find((x) => x.token === token);
        return espera(p ? { numero: p.numero, status: p.status, total: p.total } : null);
      },
      async detalhesPedido(token) {
        const db = ler();
        const p = db.pedidos.find((x) => x.token === token);
        if (!p) return espera(null);
        const ate = db.configuracoes.cliente_edita_ate || "recebido";
        const temPag = (db.pagamentos || []).some((g) => g.pedidos.some((x) => x.pedido_id === p.id));
        return espera(copia({
          numero: p.numero, status: p.status, total: p.total, tipo: p.tipo, mesa: p.mesa,
          cliente_nome: p.cliente_nome, observacao: p.observacao,
          pode_alterar: p.tipo !== "balcao" && !temPag &&
            (ate === "recebido" ? p.status === "recebido" : ate === "pronto" ? ["recebido", "preparo", "pronto"].includes(p.status) : false),
          itens: p.pedido_itens.map((l) => ({ pedido_item_id: l.id, item_id: l.item_id, nome: l.nome, preco_unit: l.preco_unit, quantidade: l.quantidade, observacao: l.observacao })),
        }));
      },
      async alterarPedidoCliente(token, itens, observacao) {
        const d = await this.detalhesPedido(token);
        if (!d) throw erro("Pedido não encontrado.");
        if (!d.pode_alterar) throw erro("Este pedido não pode mais ser alterado por aqui. Fale com nossa equipe no caixa.");
        const p = ler().pedidos.find((x) => x.token === token);
        return this._editar(p.id, itens, observacao, "cliente", null);
      },
      async alterarPedidoCaixa(p) {
        if (!String(p.cliente_nome || "").trim()) throw erro("Informe o nome do cliente (até 60 letras).");
        return this._editar(p.id, p.itens, p.observacao, "caixa", { cliente_nome: String(p.cliente_nome).trim().slice(0, 60), tipo: p.tipo, mesa: p.tipo === "mesa" ? p.mesa : null });
      },
      // mesma regra da função aplicar_edicao_pedido do banco
      async _editar(id, itens, observacao, por, extra) {
        const db = ler();
        const p = db.pedidos.find((x) => x.id === id);
        if (!p) throw erro("Pedido não encontrado.");
        if (["entregue", "cancelado"].includes(p.status)) throw erro("Este pedido já foi finalizado e não pode mais ser alterado.");
        if (!Array.isArray(itens) || !itens.length) throw erro("O pedido precisa ter pelo menos um item. Para desistir de tudo, peça o cancelamento no caixa.");
        const pags = db.pagamentos || [];
        const pagoQ = (lid) => pags.reduce((s, g) => s + (g.itens || []).filter((x) => x.pedido_item_id === lid).reduce((a, x) => a + x.quantidade, 0), 0);
        db.seq.pedido_itens = db.seq.pedido_itens || 0;
        const novas = [];
        for (const li of itens) {
          const qtd = Number(li.quantidade);
          if (!(qtd >= 1 && qtd <= 50)) throw erro("Quantidade inválida.");
          if (li.pedido_item_id) {
            const ant = p.pedido_itens.find((x) => x.id === li.pedido_item_id);
            if (!ant) throw erro("Item do pedido não encontrado. Atualize a tela.");
            const it = db.itens.find((x) => x.id === ant.item_id);
            if (qtd > ant.quantidade && !(it && it.disponivel)) throw erro(`"${ant.nome}" está esgotado. Só dá para diminuir ou tirar.`);
            if (qtd < pagoQ(ant.id)) throw erro(`"${ant.nome}" já foi pago. Estorne o pagamento antes de diminuir.`);
            novas.push({ ...ant, quantidade: qtd, observacao: String(li.observacao || "").trim().slice(0, 200) });
          } else {
            const it = db.itens.find((x) => x.id === li.item_id);
            if (!it || !it.disponivel) throw erro("Um dos itens não está mais disponível. Atualize o cardápio.");
            novas.push({ id: ++db.seq.pedido_itens, pedido_id: p.id, item_id: it.id, nome: it.nome, preco_unit: it.preco, quantidade: qtd, observacao: String(li.observacao || "").trim().slice(0, 200) });
          }
        }
        for (const ant of p.pedido_itens) {
          if (!novas.some((n) => n.id === ant.id) && pagoQ(ant.id) > 0) throw erro("Um item que você tirou já foi pago. Estorne o pagamento antes.");
        }
        const total = Math.round(novas.reduce((s, l) => s + l.preco_unit * l.quantidade, 0) * 100) / 100;
        const pago = pags.reduce((s, g) => s + g.pedidos.filter((x) => x.pedido_id === p.id).reduce((a, x) => a + x.valor, 0), 0);
        if (pago > total + 0.005) throw erro("O novo total fica menor do que já foi pago. Estorne o pagamento antes.");
        p.pago = (pago > 0 && pago >= total - 0.005) || (p.pago && pago === 0 && total <= p.total);
        p.pedido_itens = novas;
        p.total = total;
        p.observacao = String(observacao || "").trim().slice(0, 300);
        p.editado_em = p.atualizado_em = new Date().toISOString();
        p.editado_por = por;
        if (extra) Object.assign(p, extra);
        gravar(db);
        avisar("UPDATE", copia(p));
        return espera(total);
      },

      async listPedidos(desdeISO, ateISO) {
        const de = new Date(desdeISO).getTime();
        const ate = ateISO ? new Date(ateISO).getTime() : Infinity;
        const db = ler();
        const pags = db.pagamentos || [];
        return espera(copia(db.pedidos.filter((p) => {
          const t = new Date(p.criado_em).getTime();
          return t >= de && t < ate;
        }).map((p) => ({
          ...p,
          pagamento_pedidos: pags.filter((g) => g.pedidos.some((x) => x.pedido_id === p.id)).map((g) => ({
            valor: g.pedidos.find((x) => x.pedido_id === p.id).valor,
            pagamentos: {
              id: g.id, pagante: g.pagante, valor: g.valor, modo: g.modo, criado_em: g.criado_em,
              pagamento_formas: g.formas, pagamento_itens: g.itens,
            },
          })),
        }))));
      },

      // mesma regra da função registrar_pagamento do banco
      async registrarPagamento(pg) {
        const db = ler();
        db.pagamentos = db.pagamentos || [];
        db.seq.pagamentos = db.seq.pagamentos || 0;
        const r2 = (v) => Math.round(Number(v) * 100) / 100;
        const ids = [...new Set(pg.pedidos)];
        const peds = ids.map((id) => db.pedidos.find((p) => p.id === id));
        if (!ids.length || peds.some((p) => !p)) throw erro("Pedido não encontrado. Atualize a tela.");
        if (peds.some((p) => p.status === "cancelado")) throw erro("Pedido cancelado não pode receber pagamento.");
        const pagoNo = (id) => db.pagamentos.reduce((s, g) => s + g.pedidos.filter((x) => x.pedido_id === id).reduce((a, x) => a + x.valor, 0), 0);
        const falta = (p) => r2(Math.max(0, p.total - pagoNo(p.id)));
        const alocar = new Map();
        let valor = 0;
        if (pg.modo === "itens") {
          if (!pg.itens || !pg.itens.length) throw erro("Escolha os itens que esta pessoa vai pagar.");
          for (const li of pg.itens) {
            let item = null;
            for (const p of peds) item = item || p.pedido_itens.find((x) => x.id === li.pedido_item_id);
            if (!item) throw erro("Item não encontrado nesta conta. Atualize a tela.");
            const ja = db.pagamentos.reduce((s, g) => s + (g.itens || []).filter((x) => x.pedido_item_id === item.id).reduce((a, x) => a + x.quantidade, 0), 0);
            if (!(li.quantidade >= 1 && li.quantidade <= item.quantidade - ja)) throw erro(`Quantidade inválida para "${item.nome}". Talvez já tenha sido paga.`);
            alocar.set(item.pedido_id, r2((alocar.get(item.pedido_id) || 0) + item.preco_unit * li.quantidade));
            valor = r2(valor + item.preco_unit * li.quantidade);
          }
          for (const p of peds) if ((alocar.get(p.id) || 0) > falta(p) + 0.005) throw erro(`Os itens escolhidos passam do que falta pagar no pedido #${p.numero}.`);
        } else {
          valor = r2(pg.valor || 0);
          const rest = r2(peds.reduce((s, p) => s + falta(p), 0));
          if (valor <= 0) throw erro("Informe o valor a pagar.");
          if (valor > rest + 0.005) throw erro(`O valor passa do que falta pagar (${rest.toFixed(2).replace(".", ",")}).`);
          let sobra = valor;
          for (const p of [...peds].sort((a, b) => a.criado_em.localeCompare(b.criado_em) || a.id - b.id)) {
            if (sobra <= 0) break;
            const parte = r2(Math.min(sobra, falta(p)));
            if (parte > 0) { alocar.set(p.id, parte); sobra = r2(sobra - parte); }
          }
        }
        if (!pg.formas || pg.formas.length < 1 || pg.formas.length > 2) throw erro("Escolha 1 ou 2 formas de pagamento.");
        if (new Set(pg.formas.map((f) => f.forma)).size !== pg.formas.length) throw erro("Escolha duas formas de pagamento diferentes.");
        const formas = pg.formas.map((f) => {
          const v = r2(f.valor || 0);
          if (v <= 0) throw erro("O valor de cada forma de pagamento precisa ser maior que zero.");
          const recebido = f.forma === "dinheiro" && f.recebido != null && f.recebido !== "" ? r2(f.recebido) : null;
          if (recebido != null && recebido < v) throw erro("O valor recebido em dinheiro é menor que o valor a pagar em dinheiro.");
          return { forma: f.forma, valor: v, recebido, troco: recebido != null ? r2(recebido - v) : 0 };
        });
        const soma = r2(formas.reduce((s, f) => s + f.valor, 0));
        if (Math.abs(soma - valor) > 0.005) throw erro("A soma das formas não bate com o valor a pagar.");
        const g = {
          id: ++db.seq.pagamentos, pagante: String(pg.pagante || "").trim().slice(0, 60), valor, modo: pg.modo,
          criado_em: new Date().toISOString(), formas,
          pedidos: [...alocar].map(([pedido_id, v]) => ({ pedido_id, valor: v })),
          itens: pg.modo === "itens" ? pg.itens.map((x) => ({ pedido_item_id: x.pedido_item_id, quantidade: x.quantidade })) : [],
        };
        db.pagamentos.push(g);
        for (const p of peds) { p.pago = pagoNo(p.id) >= p.total - 0.005; p.atualizado_em = new Date().toISOString(); }
        gravar(db);
        peds.forEach((p) => avisar("UPDATE", copia(p)));
        return espera(g.id);
      },
      async estornarPagamento(id) {
        const db = ler();
        const g = (db.pagamentos || []).find((x) => x.id === id);
        if (!g) return espera();
        db.pagamentos = db.pagamentos.filter((x) => x !== g);
        for (const { pedido_id } of g.pedidos) {
          const p = db.pedidos.find((x) => x.id === pedido_id);
          if (!p) continue;
          const pago = db.pagamentos.reduce((s, k) => s + k.pedidos.filter((x) => x.pedido_id === p.id).reduce((a, x) => a + x.valor, 0), 0);
          p.pago = pago >= p.total - 0.005;
          p.atualizado_em = new Date().toISOString();
          avisar("UPDATE", copia(p));
        }
        gravar(db);
        return espera();
      },
      async atualizarPedido(id, patch) {
        const db = ler();
        const p = db.pedidos.find((x) => x.id === id);
        if (p) Object.assign(p, patch, { atualizado_em: new Date().toISOString() });
        gravar(db);
        avisar("UPDATE", copia(p));
        return espera();
      },
      onPedidos(cb) {
        ouvintes.add(cb);
        return () => ouvintes.delete(cb);
      },

      async login(email) {
        const db = ler();
        db.usuarios = db.usuarios || [];
        if (!db.usuarios.length) {
          db.usuarios.push({ user_id: "demo-1", email: email || "demo@mamute", criado_em: new Date().toISOString(), ultimo_acesso: null });
        }
        const u = db.usuarios.find((x) => x.email === email) || db.usuarios[0];
        u.ultimo_acesso = new Date().toISOString();
        gravar(db);
        sessionStorage.setItem("mamute_demo_login", u.user_id);
        return espera();
      },
      async listarUsuarios() {
        const eu = sessionStorage.getItem("mamute_demo_login");
        return espera((ler().usuarios || []).map((u) => ({ ...u, sou_eu: u.user_id === eu })));
      },
      async criarUsuario(email, senha) {
        if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw erro("E-mail inválido.");
        if (!senha || senha.length < 6) throw erro("A senha precisa ter pelo menos 6 caracteres.");
        const db = ler();
        db.usuarios = db.usuarios || [];
        if (db.usuarios.some((u) => u.email.toLowerCase() === email.toLowerCase())) throw erro("Este e-mail já tem cadastro. Use outro e-mail.");
        db.usuarios.push({ user_id: "demo-" + Date.now(), email, criado_em: new Date().toISOString(), ultimo_acesso: null });
        gravar(db);
        return espera();
      },
      async removerUsuario(userId) {
        if (userId === sessionStorage.getItem("mamute_demo_login")) throw erro("Você não pode remover o seu próprio usuário.");
        const db = ler();
        db.usuarios = (db.usuarios || []).filter((u) => u.user_id !== userId);
        gravar(db);
        return espera();
      },
      async trocarSenha(nova) {
        if (!nova || nova.length < 6) throw erro("A senha precisa ter pelo menos 6 caracteres.");
        return espera();
      },
      async logout() { sessionStorage.removeItem("mamute_demo_login"); },
      async sessao() { return sessionStorage.getItem("mamute_demo_login") ? { email: "demonstração" } : null; },
      async isAdmin() { return true; },
      resetar() { localStorage.removeItem(CHAVE); },
    };
  }

  window.Api = usarSupabase ? criarSupabase() : criarDemo();
})();
