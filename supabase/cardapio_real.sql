-- =====================================================================
-- Mamute Café: cardápio real (81 itens em 18 categorias)
--
-- O que este script faz:
--   1. Apaga os 5 itens de teste e as categorias de teste vazias.
--      Pedidos antigos continuam no relatório com o nome do item.
--   2. Cadastra as categorias e os itens do cardápio (Cardapio_Mamute.pdf).
--
-- Como usar: Supabase > SQL Editor > New query > cole tudo > Run.
-- Pode rodar mais de uma vez: não duplica itens que já existem.
-- Depois, a Beta pode ajustar tudo pelo painel do caixa (aba Cardápio).
-- =====================================================================

-- 1. Remove os itens de teste
delete from public.itens
 where nome in ('Espresso', 'Chá de camomila', 'Suco de laranja', 'Pão de queijo', 'Torta de limão');

delete from public.categorias c
 where c.nome in ('Cafés', 'Chás', 'Sucos', 'Salgados', 'Doces e tortas')
   and not exists (select 1 from public.itens i where i.categoria_id = c.id);

-- 2. Cadastra o cardápio
do $$
declare
  v_cat bigint;
begin

  -- Cafés puros
  select id into v_cat from public.categorias where nome = 'Cafés puros';
  if v_cat is null then
    insert into public.categorias (nome, ordem) values ('Cafés puros', 1) returning id into v_cat;
  else
    update public.categorias set ordem = 1 where id = v_cat;
  end if;
  insert into public.itens (categoria_id, nome, descricao, ingredientes, preco, ordem)
  select v_cat, x.nome, x.descricao, x.ingredientes, x.preco, x.ordem
    from (values
      ('Espresso Primal', 'A força concentrada do nosso grão.', 'Café espresso', 9.00, 1),
      ('Pata de Mamute', 'Dose dupla de Espresso para grandes jornadas.', 'Dose dupla de café espresso', 12.00, 2),
      ('Degelo do Mamute (Carioca)', 'Espresso suavizado com água quente.', 'Café espresso e água quente', 9.00, 3),
      ('Panna Glacial', 'Espresso coroado com uma nuvem de chantilly.', 'Café espresso e chantilly', 14.00, 4)
    ) as x(nome, descricao, ingredientes, preco, ordem)
   where not exists (select 1 from public.itens i where i.nome = x.nome);

  -- Cafés filtrados
  select id into v_cat from public.categorias where nome = 'Cafés filtrados';
  if v_cat is null then
    insert into public.categorias (nome, ordem) values ('Cafés filtrados', 2) returning id into v_cat;
  else
    update public.categorias set ordem = 2 where id = v_cat;
  end if;
  insert into public.itens (categoria_id, nome, descricao, ingredientes, preco, ordem)
  select v_cat, x.nome, x.descricao, x.ingredientes, x.preco, x.ordem
    from (values
      ('Eco da Caverna (Filtro Inox)', 'Café encorpado, mantendo os óleos e a alma do grão.', 'Café filtrado no filtro inox', 12.00, 1),
      ('Ancestralidade (Prensa Francesa)', 'Imersão total que revela doçura e corpo rústico.', 'Café preparado na prensa francesa', 18.00, 2),
      ('Pureza da Tundra (Hario V-60)', 'Café limpo, brilhante e de acidez acentuada.', 'Café filtrado no método Hario V-60', 18.00, 3),
      ('AeroMamute (Aeropress)', 'Café filtrado sob pressão, resultando numa xícara limpa, intensa e com doçura acentuada.', 'Café preparado na Aeropress', 20.00, 4)
    ) as x(nome, descricao, ingredientes, preco, ordem)
   where not exists (select 1 from public.itens i where i.nome = x.nome);

  -- Cafés com leite
  select id into v_cat from public.categorias where nome = 'Cafés com leite';
  if v_cat is null then
    insert into public.categorias (nome, ordem) values ('Cafés com leite', 3) returning id into v_cat;
  else
    update public.categorias set ordem = 3 where id = v_cat;
  end if;
  insert into public.itens (categoria_id, nome, descricao, ingredientes, preco, ordem)
  select v_cat, x.nome, x.descricao, x.ingredientes, x.preco, x.ordem
    from (values
      ('Sinal do Explorador (Macchiato)', 'Espresso ''marcado'' com espuma de leite.', 'Café espresso e espuma de leite', 10.00, 1),
      ('Latte', 'Uma dose de espresso especial combinada com leite perfeitamente vaporizado. Textura sedosa, aveludada e naturalmente adocicada, servida em tamanho menor para garantir o equilíbrio perfeito.', 'Café espresso e leite vaporizado', 14.00, 2),
      ('Café com Leite', 'O clássico do dia a dia. Uma dose de espresso especial combinada com leite integral aquecido. Direto, quente e reconfortante.', 'Café espresso e leite integral', 15.00, 3),
      ('Ouro do Mamute (Latte Caramelo)', 'Nosso Latte com calda de caramelo.', 'Café espresso, leite vaporizado e calda de caramelo', 16.00, 4),
      ('Capuccino da Caverna (Tradicional Italiano)', 'Equilíbrio entre café, leite e especiarias.', 'Café, leite e especiarias', 15.00, 5),
      ('Coração do Mamute (Capuccino Brasileiro)', 'Capuccino com exclusivo creme de café denso.', 'Café, leite e creme de café', 15.00, 6),
      ('Fenda de Avelã (Capuccino Nutella)', 'Camada espessa de avelã.', 'Café, leite e Nutella', 20.00, 7),
      ('Capuccino da Rocha (Ovomaltine)', 'Crocante com flocos de malte.', 'Café, leite e Ovomaltine', 18.00, 8),
      ('Pico de Neve (Capuccino Alpino)', 'Com chocolate Alpino.', 'Café, leite e chocolate Alpino', 20.00, 9)
    ) as x(nome, descricao, ingredientes, preco, ordem)
   where not exists (select 1 from public.itens i where i.nome = x.nome);

  -- Frappés
  select id into v_cat from public.categorias where nome = 'Frappés';
  if v_cat is null then
    insert into public.categorias (nome, ordem) values ('Frappés', 4) returning id into v_cat;
  else
    update public.categorias set ordem = 4 where id = v_cat;
  end if;
  insert into public.itens (categoria_id, nome, descricao, ingredientes, preco, ordem)
  select v_cat, x.nome, x.descricao, x.ingredientes, x.preco, x.ordem
    from (values
      ('Era do Gelo (Frappé Baunilha)', 'Combinamos a intensidade do nosso café com a doçura da baunilha e um toque de canela.', 'Café, leite, gelo, baunilha e canela', 18.00, 1),
      ('Avalanche de Malte (Frappé Ovomaltine)', 'Batido com café e leite, finalizado com flocos crocantes.', 'Café, leite, gelo e Ovomaltine', 19.00, 2),
      ('Nevasca Alpina (Frappé Alpino)', 'Encontro do chocolate alpino com café e gelo batido.', 'Café, leite, gelo e chocolate Alpino', 20.00, 3),
      ('Abismo de Nutella (Frappuccino Nutella)', 'Uma nevasca cremosa com o delicioso creme de avelã.', 'Café, leite, gelo e Nutella', 22.00, 4)
    ) as x(nome, descricao, ingredientes, preco, ordem)
   where not exists (select 1 from public.itens i where i.nome = x.nome);

  -- Refrescos com café
  select id into v_cat from public.categorias where nome = 'Refrescos com café';
  if v_cat is null then
    insert into public.categorias (nome, ordem) values ('Refrescos com café', 5) returning id into v_cat;
  else
    update public.categorias set ordem = 5 where id = v_cat;
  end if;
  insert into public.itens (categoria_id, nome, descricao, ingredientes, preco, ordem)
  select v_cat, x.nome, x.descricao, x.ingredientes, x.preco, x.ordem
    from (values
      ('Degelo do Ártico (Affogato)', 'Um conflito de temperaturas. Duas bolas de sorvete de baunilha banhadas pelo calor do Espresso Primal.', 'Sorvete de baunilha (2 bolas) e café espresso', 16.00, 1),
      ('Marfim Glacial (Espresso Tônica)', 'A clareza da água tônica com a força do espresso. Visual em camadas, como o gelo profundo.', 'Água tônica, café espresso e gelo', 18.00, 2),
      ('Orange Espresso', 'O encontro cítrico do suco de laranja com a intensidade do café. Energizante e vibrante.', 'Suco de laranja e café espresso', 20.00, 3),
      ('Sol da Meia Noite (Coado com Hortelã e Laranja)', 'O frescor intenso da hortelã com a doçura rústica do mel silvestre, filtrado diretamente no gelo, com uma rodela de laranja para equilibrar os sentidos.', 'Café coado, hortelã, mel silvestre, gelo e laranja', 20.00, 4)
    ) as x(nome, descricao, ingredientes, preco, ordem)
   where not exists (select 1 from public.itens i where i.nome = x.nome);

  -- Energia da tribo
  select id into v_cat from public.categorias where nome = 'Energia da tribo';
  if v_cat is null then
    insert into public.categorias (nome, ordem) values ('Energia da tribo', 6) returning id into v_cat;
  else
    update public.categorias set ordem = 6 where id = v_cat;
  end if;
  insert into public.itens (categoria_id, nome, descricao, ingredientes, preco, ordem)
  select v_cat, x.nome, x.descricao, x.ingredientes, x.preco, x.ordem
    from (values
      ('Galope do Mamute', 'Açaí + café espresso. Um encontro inusitado que dá um belo galope.', 'Açaí e café espresso', 20.00, 1),
      ('Mamute Turbinado', 'Mais cremosidade, mais sabor e energia de sobra.', 'Açaí, café espresso, leite condensado e leite em pó tostado', 24.00, 2),
      ('Força do Mamute (Shake Proteico)', 'Nossa dose máxima de energia: Whey Protein batido com leite, um toque de pasta de amendoim e um Espresso Primal para acelerar sua jornada.', 'Whey protein, leite, pasta de amendoim e café espresso', 20.00, 3)
    ) as x(nome, descricao, ingredientes, preco, ordem)
   where not exists (select 1 from public.itens i where i.nome = x.nome);

  -- Chocolates e chás
  select id into v_cat from public.categorias where nome = 'Chocolates e chás';
  if v_cat is null then
    insert into public.categorias (nome, ordem) values ('Chocolates e chás', 7) returning id into v_cat;
  else
    update public.categorias set ordem = 7 where id = v_cat;
  end if;
  insert into public.itens (categoria_id, nome, descricao, ingredientes, preco, ordem)
  select v_cat, x.nome, x.descricao, x.ingredientes, x.preco, x.ordem
    from (values
      ('Calor da Fogueira (Chocolate Quente Cremoso)', 'Chocolate denso e aveludado, para aquecer o corpo e a alma.', '', 18.00, 1),
      ('Manto Negro Gelado (Chocolate Gelado)', 'A versão refrescante do nosso chocolate, intenso e reconfortante na medida certa.', '', 18.00, 2),
      ('Chai Latte', 'Clássico chá preto indiano com especiarias e leite vaporizado, finalizado com canela. Aromático, adocicado e levemente picante. Servido quente ou gelado (informe na observação).', 'Chá preto, especiarias, leite vaporizado e canela', 18.00, 3)
    ) as x(nome, descricao, ingredientes, preco, ordem)
   where not exists (select 1 from public.itens i where i.nome = x.nome);

  -- Smoothies de iogurte
  select id into v_cat from public.categorias where nome = 'Smoothies de iogurte';
  if v_cat is null then
    insert into public.categorias (nome, ordem) values ('Smoothies de iogurte', 8) returning id into v_cat;
  else
    update public.categorias set ordem = 8 where id = v_cat;
  end if;
  insert into public.itens (categoria_id, nome, descricao, ingredientes, preco, ordem)
  select v_cat, x.nome, x.descricao, x.ingredientes, x.preco, x.ordem
    from (values
      ('Manto de Morango', 'Smoothie cremoso de morango, sem café.', 'Iogurte natural artesanal e polpa de morango', 25.00, 1),
      ('Ouro Tropical de Maracujá', 'Textura aveludada e refrescante, sem café.', 'Iogurte natural artesanal e polpa de maracujá', 25.00, 2)
    ) as x(nome, descricao, ingredientes, preco, ordem)
   where not exists (select 1 from public.itens i where i.nome = x.nome);

  -- Sucos
  select id into v_cat from public.categorias where nome = 'Sucos';
  if v_cat is null then
    insert into public.categorias (nome, ordem) values ('Sucos', 9) returning id into v_cat;
  else
    update public.categorias set ordem = 9 where id = v_cat;
  end if;
  insert into public.itens (categoria_id, nome, descricao, ingredientes, preco, ordem)
  select v_cat, x.nome, x.descricao, x.ingredientes, x.preco, x.ordem
    from (values
      ('Suco de polpa com água', 'Sabores: maracujá, tangerina, laranja ou manga. Informe o sabor na observação.', 'Polpa de fruta e água', 13.00, 1),
      ('Suco de polpa com leite', 'Sabores: maracujá, tangerina, laranja ou manga. Informe o sabor na observação.', 'Polpa de fruta e leite', 15.00, 2),
      ('Suco de fruta congelada com água', 'Sabores: abacaxi com hortelã, morango ou frutas vermelhas. Informe o sabor na observação.', 'Fruta congelada e água', 16.00, 3),
      ('Suco de fruta congelada com leite', 'Sabores: abacaxi com hortelã, morango ou frutas vermelhas. Informe o sabor na observação.', 'Fruta congelada e leite', 19.00, 4),
      ('Suco Detox', 'Polpa com água.', 'Polpa detox e água', 15.00, 5)
    ) as x(nome, descricao, ingredientes, preco, ordem)
   where not exists (select 1 from public.itens i where i.nome = x.nome);

  -- Sodas, águas e refrigerantes
  select id into v_cat from public.categorias where nome = 'Sodas, águas e refrigerantes';
  if v_cat is null then
    insert into public.categorias (nome, ordem) values ('Sodas, águas e refrigerantes', 10) returning id into v_cat;
  else
    update public.categorias set ordem = 10 where id = v_cat;
  end if;
  insert into public.itens (categoria_id, nome, descricao, ingredientes, preco, ordem)
  select v_cat, x.nome, x.descricao, x.ingredientes, x.preco, x.ordem
    from (values
      ('Soda Italiana', 'Sabores: limão siciliano, frutas vermelhas ou maçã verde. Informe o sabor na observação.', '', 15.00, 1),
      ('Água mineral sem gás', '', '', 5.00, 2),
      ('Água mineral com gás', '', '', 6.00, 3),
      ('H2Oh', 'Água com gás saborizada, limão ou limoneto. Informe o sabor na observação.', '', 8.00, 4),
      ('Coca-Cola', 'Normal ou Zero. Informe na observação.', '', 8.00, 5),
      ('Água Tônica', '', '', 8.00, 6),
      ('Energético Monster (lata)', '', '', 18.00, 7)
    ) as x(nome, descricao, ingredientes, preco, ordem)
   where not exists (select 1 from public.itens i where i.nome = x.nome);

  -- Pães na chapa
  select id into v_cat from public.categorias where nome = 'Pães na chapa';
  if v_cat is null then
    insert into public.categorias (nome, ordem) values ('Pães na chapa', 11) returning id into v_cat;
  else
    update public.categorias set ordem = 11 where id = v_cat;
  end if;
  insert into public.itens (categoria_id, nome, descricao, ingredientes, preco, ordem)
  select v_cat, x.nome, x.descricao, x.ingredientes, x.preco, x.ordem
    from (values
      ('Pão na chapa', 'Duas fatias do nosso pão artesanal, seladas na manteiga de verdade.', 'Pão artesanal da casa e manteiga', 9.00, 1),
      ('Pão Gratinado de Cream Cheese', 'Duas fatias do nosso pão artesanal, recheado com cream cheese e finalizado com crosta crocante de muçarela.', 'Pão artesanal, cream cheese e muçarela', 18.00, 2),
      ('Pão Duo Mamute', 'Uma fatia do nosso pão artesanal gratinada com crosta de muçarela e cream cheese, e outra fatia coberta com Nutella autêntica.', 'Pão artesanal, muçarela, cream cheese e Nutella', 20.00, 3),
      ('Misto Quente Tradicional', 'Duas fatias do nosso pão artesanal da casa, recheado com 3 fatias de presunto e 2 de queijo derretido. O clássico executado com precisão.', 'Pão artesanal, presunto e queijo', 18.00, 4),
      ('Misto Leve', 'Opção equilibrada e proteica com peito de peru defumado e queijo branco grelhados no nosso pão artesanal.', 'Pão artesanal, peito de peru defumado e queijo branco', 21.00, 5)
    ) as x(nome, descricao, ingredientes, preco, ordem)
   where not exists (select 1 from public.itens i where i.nome = x.nome);

  -- Ovos e brunch
  select id into v_cat from public.categorias where nome = 'Ovos e brunch';
  if v_cat is null then
    insert into public.categorias (nome, ordem) values ('Ovos e brunch', 12) returning id into v_cat;
  else
    update public.categorias set ordem = 12 where id = v_cat;
  end if;
  insert into public.itens (categoria_id, nome, descricao, ingredientes, preco, ordem)
  select v_cat, x.nome, x.descricao, x.ingredientes, x.preco, x.ordem
    from (values
      ('Ovos mexidos', 'Dois ovos preparados na hora, acompanhados de tomatinhos cereja frescos.', 'Ovos e tomate cereja', 16.00, 1),
      ('Ovos mexidos com pão', 'Uma fatia de pão artesanal tostado na manteiga, 2 ovos mexidos acompanhados de tomatinhos cereja frescos.', 'Pão artesanal, manteiga, ovos e tomate cereja', 18.00, 2),
      ('Combo proteico', 'Uma fatia de pão artesanal tostado na manteiga, 2 ovos mexidos e bacon, acompanhados de tomatinhos cereja frescos.', 'Pão artesanal, manteiga, ovos, bacon e tomate cereja', 24.00, 3),
      ('Combo da Terra', 'Uma fatia de pão artesanal tostado na manteiga, 2 ovos mexidos, bacon e banana da terra na manteiga, acompanhados de tomatinhos cereja frescos.', 'Pão artesanal, manteiga, ovos, bacon, banana da terra e tomate cereja', 28.00, 4)
    ) as x(nome, descricao, ingredientes, preco, ordem)
   where not exists (select 1 from public.itens i where i.nome = x.nome);

  -- Clássicos franceses
  select id into v_cat from public.categorias where nome = 'Clássicos franceses';
  if v_cat is null then
    insert into public.categorias (nome, ordem) values ('Clássicos franceses', 13) returning id into v_cat;
  else
    update public.categorias set ordem = 13 where id = v_cat;
  end if;
  insert into public.itens (categoria_id, nome, descricao, ingredientes, preco, ordem)
  select v_cat, x.nome, x.descricao, x.ingredientes, x.preco, x.ordem
    from (values
      ('Croque Monsieur Artesanal', 'Um ícone de Paris adaptado à nossa panificação. Duas fatias generosas do nosso pão artesanal, recheadas com presunto e queijo, cobertas com molho bechamel artesanal e gratinadas com queijo.', 'Pão artesanal, presunto, queijo e molho bechamel', 25.00, 1),
      ('Croque Madame', 'O mesmo preparo do Monsieur, coroado com um ovo de gema mole. Ao cortar, a gema se mistura ao molho e ao queijo.', 'Pão artesanal, presunto, queijo, molho bechamel e ovo', 29.00, 2),
      ('Croque Absoluto', 'Frango desfiado cremoso no pão artesanal, finalizado com bechamel, crosta gratinada e ovo de gema mole.', 'Pão artesanal, frango desfiado, molho bechamel, queijo e ovo', 32.00, 3)
    ) as x(nome, descricao, ingredientes, preco, ordem)
   where not exists (select 1 from public.itens i where i.nome = x.nome);

  -- Tapiocas e crepiocas
  select id into v_cat from public.categorias where nome = 'Tapiocas e crepiocas';
  if v_cat is null then
    insert into public.categorias (nome, ordem) values ('Tapiocas e crepiocas', 14) returning id into v_cat;
  else
    update public.categorias set ordem = 14 where id = v_cat;
  end if;
  insert into public.itens (categoria_id, nome, descricao, ingredientes, preco, ordem)
  select v_cat, x.nome, x.descricao, x.ingredientes, x.preco, x.ordem
    from (values
      ('A Clássica', 'Escolha a base: tapioca tradicional ou crepioca (com ovo). Informe na observação.', 'Presunto e muçarela', 20.00, 1),
      ('A Leve', 'Escolha a base: tapioca tradicional ou crepioca (com ovo). Informe na observação.', 'Peito de peru defumado e queijo branco grelhado', 24.00, 2),
      ('A Favorita', 'Escolha a base: tapioca tradicional ou crepioca (com ovo). Informe na observação.', 'Frango desfiado com tempero da casa e toque cremoso', 27.00, 3)
    ) as x(nome, descricao, ingredientes, preco, ordem)
   where not exists (select 1 from public.itens i where i.nome = x.nome);

  -- Tortas salgadas e quiches
  select id into v_cat from public.categorias where nome = 'Tortas salgadas e quiches';
  if v_cat is null then
    insert into public.categorias (nome, ordem) values ('Tortas salgadas e quiches', 15) returning id into v_cat;
  else
    update public.categorias set ordem = 15 where id = v_cat;
  end if;
  insert into public.itens (categoria_id, nome, descricao, ingredientes, preco, ordem)
  select v_cat, x.nome, x.descricao, x.ingredientes, x.preco, x.ordem
    from (values
      ('Torta de Palmito', 'Produto autoral.', '', 18.00, 1),
      ('Torta Clássica de Frango com Requeijão', 'Produto autoral.', 'Frango e requeijão', 18.00, 2),
      ('Torta Mineira de Carne Seca com Requeijão', 'Produto autoral.', 'Carne seca e requeijão', 20.00, 3),
      ('Quiche de Alho Poró', 'Produto autoral.', '', 15.00, 4),
      ('Quiche de Brócolis', 'Produto autoral.', '', 15.00, 5)
    ) as x(nome, descricao, ingredientes, preco, ordem)
   where not exists (select 1 from public.itens i where i.nome = x.nome);

  -- Pães de queijo
  select id into v_cat from public.categorias where nome = 'Pães de queijo';
  if v_cat is null then
    insert into public.categorias (nome, ordem) values ('Pães de queijo', 16) returning id into v_cat;
  else
    update public.categorias set ordem = 16 where id = v_cat;
  end if;
  insert into public.itens (categoria_id, nome, descricao, ingredientes, preco, ordem)
  select v_cat, x.nome, x.descricao, x.ingredientes, x.preco, x.ordem
    from (values
      ('Pérolas Tradicionais', 'Receita rústica de queijos curados, servida em cestinha com 5 unidades. O clássico mineiro, rústico por fora e macio por dentro.', '', 12.00, 1)
    ) as x(nome, descricao, ingredientes, preco, ordem)
   where not exists (select 1 from public.itens i where i.nome = x.nome);

  -- Sobremesas
  select id into v_cat from public.categorias where nome = 'Sobremesas';
  if v_cat is null then
    insert into public.categorias (nome, ordem) values ('Sobremesas', 17) returning id into v_cat;
  else
    update public.categorias set ordem = 17 where id = v_cat;
  end if;
  insert into public.itens (categoria_id, nome, descricao, ingredientes, preco, ordem)
  select v_cat, x.nome, x.descricao, x.ingredientes, x.preco, x.ordem
    from (values
      ('Brownie com Sorvete', '', '', 22.00, 1),
      ('Torta Mousse Chocolate Meio Amargo', '', '', 20.00, 2),
      ('Torta Mousse Doce de Leite', '', '', 20.00, 3),
      ('Torta Mousse Maracujá', '', '', 20.00, 4),
      ('Torta Mousse Paçoca', '', '', 20.00, 5)
    ) as x(nome, descricao, ingredientes, preco, ordem)
   where not exists (select 1 from public.itens i where i.nome = x.nome);

  -- Adicionais
  select id into v_cat from public.categorias where nome = 'Adicionais';
  if v_cat is null then
    insert into public.categorias (nome, ordem) values ('Adicionais', 18) returning id into v_cat;
  else
    update public.categorias set ordem = 18 where id = v_cat;
  end if;
  insert into public.itens (categoria_id, nome, descricao, ingredientes, preco, ordem)
  select v_cat, x.nome, x.descricao, x.ingredientes, x.preco, x.ordem
    from (values
      ('Adicional: Chantilly', 'Para mais cremosidade nas bebidas. Diga na observação em qual bebida.', '', 4.00, 1),
      ('Adicional: Leite Zero Lactose', 'Troca o leite da bebida por zero lactose. Diga na observação em qual bebida.', '', 5.00, 2),
      ('Adicional: Frappé Supremo', 'Uma bola de sorvete de baunilha batida na hora junto ao frappé. Diga na observação em qual frappé.', 'Sorvete de baunilha', 5.00, 3),
      ('Adicional: Pasta de Amendoim Integral', 'Para turbinar o shake proteico.', 'Pasta de amendoim integral', 4.00, 4),
      ('Adicional: Sementes de Chia', 'Para os smoothies de iogurte.', 'Sementes de chia', 2.00, 5),
      ('Adicional: Ovo', 'Para os pães na chapa.', '', 4.00, 6),
      ('Adicional: Bacon', 'Para os pães na chapa.', '', 4.00, 7),
      ('Adicional: Creme de Goiabada', 'Para os pães de queijo.', '', 5.00, 8),
      ('Adicional: Creme de Doce de Leite', 'Para os pães de queijo.', '', 5.00, 9),
      ('Acompanhamento: Salada Fresh', 'Dica do Chef para acompanhar as tortas e quiches.', 'Alface, tomate cereja e azeite de oliva', 5.00, 10)
    ) as x(nome, descricao, ingredientes, preco, ordem)
   where not exists (select 1 from public.itens i where i.nome = x.nome);
end $$;

-- Conferência: quantos itens ficaram em cada categoria
select c.ordem, c.nome as categoria, count(i.id) as itens
  from public.categorias c left join public.itens i on i.categoria_id = c.id
 group by c.id order by c.ordem;
