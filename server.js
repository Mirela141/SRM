
const express = require('express');
const path = require('path');
const bcrypt = require('bcryptjs');
const db = require('./db');
require('dotenv').config();

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(express.static(__dirname));

const perfis = {
  admin: 'Administrador',
  requester: 'Requisitante',
  manager: 'Gestor de area',
  store: 'Almoxarife',
  coordinator: 'Coordenador de suprimentos'
};

const perfilBanco = perfil => {
  if (!perfil) return null;
  const p = String(perfil).trim().toLowerCase();
  if (p === 'admin' || p === 'administrador') return perfis.admin;
  if (p === 'requester' || p === 'requisitante') return perfis.requester;
  if (p === 'manager' || p === 'gestor de área' || p === 'gestor de area') return perfis.manager;
  if (p === 'store' || p === 'almoxarife') return perfis.store;
  if (p === 'coordinator' || p === 'coordenador de suprimentos') return perfis.coordinator;
  return perfil;
};

const perfilFrontend = perfil => ({
  'Administrador': 'admin',
  'Requisitante': 'requester',
  'Gestor de area': 'manager',
  'Almoxarife': 'store',
  'Coordenador de suprimentos': 'coordinator'
}[perfil] || perfil);

const usuarioPublico = u => ({
  id: u.id_usuario,
  nome: u.nome_completo,
  email: u.email,
  matricula: u.matricula,
  perfil: perfilFrontend(u.perfil_acesso),
  perfilBanco: u.perfil_acesso,
  setorId: u.setor_id,
  setor: u.nome_setor || null,
  siglaSetor: u.sigla_setor || null,
  cargo: u.cargo,
  telefone: u.telefone_ramal,
  status: u.status_usuario
});

const numero = valor => Number(valor || 0);
const valorBody = (body, ...chaves) => {
  for (const chave of chaves) {
    if (body[chave] !== undefined) return body[chave];
  }
  return undefined;
};

const dataAtual = () => new Date().toISOString().slice(0, 19).replace('T', ' ');

async function registrarHistorico(conn, requisicaoId, usuarioId, anterior, novo, comentario) {
  await conn.query(
    `INSERT INTO requisicao_historico
     (requisicao_id, usuario_id, status_anterior, status_novo, comentario)
     VALUES (?, ?, ?, ?, ?)`,
    [requisicaoId, usuarioId, anterior || null, novo || null, comentario || null]
  );
}

async function registrarLog(conn, usuarioId, tabela, registroId, acao, anterior, novo) {
  await conn.query(
    `INSERT INTO log_auditoria
     (usuario_id, tabela_afetada, registro_id, acao, valor_anterior, valor_novo)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [
      usuarioId || null,
      tabela || null,
      registroId || null,
      acao || null,
      anterior == null ? null : JSON.stringify(anterior),
      novo == null ? null : JSON.stringify(novo)
    ]
  );
}

async function notificar(conn, usuarioId, mensagem, link) {
  if (!usuarioId) return;
  await conn.query(
    `INSERT INTO notificacao (usuario_id, mensagem, link_registro)
     VALUES (?, ?, ?)`,
    [usuarioId, mensagem, link || null]
  );
}

async function obterUsuario(id) {
  const [rows] = await db.query(
    `SELECT u.*, s.nome_setor, s.sigla_setor
     FROM usuario u
     LEFT JOIN setor s ON s.id_setor = u.setor_id
     WHERE u.id_usuario = ?`,
    [id]
  );
  return rows[0] || null;
}

function erro(res, err, mensagem = 'Não foi possível concluir a operação.') {
  console.error(err);
  return res.status(500).json({
    erro: mensagem,
    detalhe: process.env.NODE_ENV === 'development' ? err.message : undefined
  });
}

// TESTE DA CONEXÃO
app.get('/api/teste', async (req, res) => {
  try {
    const [rows] = await db.query('SELECT COUNT(*) AS total FROM usuario');
    res.json({
      mensagem: 'Conexão com MySQL realizada!',
      usuarios: rows[0].total
    });
  } catch (err) {
    erro(res, err, 'Erro ao conectar ao banco de dados.');
  }
});

// LOGIN
app.post('/api/login', async (req, res) => {
  try {
    const { email, senha } = req.body;

    if (!email || !senha) {
      return res.status(400).json({ erro: 'Informe o e-mail e a senha.' });
    }

    const [rows] = await db.query(
      `SELECT u.*, s.nome_setor, s.sigla_setor
       FROM usuario u
       LEFT JOIN setor s ON s.id_setor = u.setor_id
       WHERE u.email = ?
       LIMIT 1`,
      [email]
    );

    const usuario = rows[0];

    if (!usuario || usuario.status_usuario !== 'Ativo') {
      return res.status(401).json({ erro: 'E-mail ou senha inválidos.' });
    }

    const senhaCorreta = await bcrypt.compare(senha, usuario.senha_hash);

    if (!senhaCorreta) {
      return res.status(401).json({ erro: 'E-mail ou senha inválidos.' });
    }

    await db.query(
      'UPDATE usuario SET tentativas_login = 0, bloqueado_ate = NULL WHERE id_usuario = ?',
      [usuario.id_usuario]
    );

    res.json({
      mensagem: 'Login realizado com sucesso.',
      usuario: usuarioPublico(usuario)
    });
  } catch (err) {
    erro(res, err, 'Erro ao realizar login.');
  }
});

// MATERIAIS - LISTAR
app.get('/api/materiais', async (req, res) => {
  try {
    const [rows] = await db.query(
      `SELECT id_material, codigo_material, descricao_material,
              categoria_material, unidade_medida, localizacao_estoque,
              estoque_minimo, estoque_atual, custo_unitario,
              exige_ca, numero_ca, status_material
       FROM material
       ORDER BY descricao_material`
    );
    res.json(rows);
  } catch (err) {
    erro(res, err, 'Erro ao carregar materiais.');
  }
});

// MATERIAIS - CADASTRAR
app.post('/api/materiais', async (req, res) => {
  try {
    const b = req.body;
    const codigo = valorBody(b, 'codigo_material', 'codigo', 'code');
    const descricao = valorBody(b, 'descricao_material', 'descricao', 'name');

    if (!codigo || !descricao) {
      return res.status(400).json({ erro: 'Informe o código e a descrição do material.' });
    }

    const [result] = await db.query(
      `INSERT INTO material
       (codigo_material, descricao_material, categoria_material,
        unidade_medida, localizacao_estoque, estoque_minimo,
        estoque_atual, custo_unitario, exige_ca, numero_ca, status_material)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        codigo,
        descricao,
        valorBody(b, 'categoria_material', 'categoria', 'category') || 'Geral',
        valorBody(b, 'unidade_medida', 'unidade', 'unit') || 'UN',
        valorBody(b, 'localizacao_estoque', 'localizacao', 'location') || '',
        numero(valorBody(b, 'estoque_minimo', 'min')),
        numero(valorBody(b, 'estoque_atual', 'estoque', 'stock')),
        numero(valorBody(b, 'custo_unitario', 'custo', 'cost')),
        valorBody(b, 'exige_ca', 'exigeCA') ? 1 : 0,
        valorBody(b, 'numero_ca', 'numeroCA') || null,
        'Ativo'
      ]
    );

    res.status(201).json({
      mensagem: 'Material cadastrado com sucesso.',
      id: result.insertId
    });
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') {
      return res.status(409).json({ erro: 'Já existe um material com esse código.' });
    }
    erro(res, err, 'Erro ao cadastrar material.');
  }
});

// REQUISIÇÕES - LISTAR
app.get('/api/requisicoes', async (req, res) => {
  try {
    const [requisicoes] = await db.query(
      `SELECT r.*,
              u.nome_completo AS requisitante_nome,
              s.nome_setor AS setor_nome,
              s.sigla_setor AS setor_sigla
       FROM requisicao r
       INNER JOIN usuario u ON u.id_usuario = r.requisitante_id
       INNER JOIN setor s ON s.id_setor = r.setor_id
       ORDER BY r.data_requisicao DESC`
    );

    for (const r of requisicoes) {
      const [itens] = await db.query(
        `SELECT ri.*,
                m.codigo_material,
                m.descricao_material,
                m.unidade_medida,
                m.estoque_atual,
                m.custo_unitario
         FROM requisicao_item ri
         INNER JOIN material m ON m.id_material = ri.material_id
         WHERE ri.requisicao_id = ?
         ORDER BY ri.id_item`,
        [r.id_requisicao]
      );

      r.itens = itens;
    }

    res.json(requisicoes);
  } catch (err) {
    erro(res, err, 'Erro ao carregar requisições.');
  }
});

// REQUISIÇÕES - CADASTRAR
app.post('/api/requisicoes', async (req, res) => {
  const conn = await db.getConnection();

  try {
    await conn.beginTransaction();

    const b = req.body;
    const usuarioId = numero(valorBody(b, 'usuarioId', 'requisitante_id', 'userId'));
    const setorId = numero(valorBody(b, 'setorId', 'setor_id', 'sectorId'));
    const finalidade = valorBody(b, 'finalidade', 'purpose') || 'Uso interno';
    const dataNecessidade = valorBody(b, 'dataNecessidade', 'data_necessidade', 'needDate');
    const justificativa = valorBody(b, 'justificativa', 'justification') || '';
    const itens = valorBody(b, 'itens', 'items') || [];

    if (!usuarioId || !setorId || !dataNecessidade || !justificativa || !itens.length) {
      await conn.rollback();
      return res.status(400).json({ erro: 'Preencha os dados da requisição e adicione pelo menos um material.' });
    }

    const [usuario] = await conn.query(
      'SELECT id_usuario, setor_id FROM usuario WHERE id_usuario = ? AND status_usuario = "Ativo"',
      [usuarioId]
    );

    if (!usuario.length) {
      await conn.rollback();
      return res.status(400).json({ erro: 'Requisitante não encontrado ou inativo.' });
    }

    const [setor] = await conn.query(
      'SELECT id_setor FROM setor WHERE id_setor = ? AND status_setor = "Ativo"',
      [setorId]
    );

    if (!setor.length) {
      await conn.rollback();
      return res.status(400).json({ erro: 'Setor não encontrado ou inativo.' });
    }

    let total = 0;
    const itensValidados = [];

    for (const item of itens) {
      const materialId = numero(valorBody(item, 'materialId', 'material_id', 'id_material'));
      const quantidade = numero(valorBody(item, 'quantidade', 'qty', 'quantidade_solicitada'));

      if (!materialId || quantidade <= 0) {
        await conn.rollback();
        return res.status(400).json({ erro: 'Existe um item com material ou quantidade inválida.' });
      }

      const [materiais] = await conn.query(
        'SELECT id_material, custo_unitario FROM material WHERE id_material = ? AND status_material = "Ativo"',
        [materialId]
      );

      if (!materiais.length) {
        await conn.rollback();
        return res.status(400).json({ erro: `Material ${materialId} não encontrado ou inativo.` });
      }

      const custo = numero(materiais[0].custo_unitario);
      total += quantidade * custo;
      itensValidados.push({ materialId, quantidade });
    }

    const numeroReq = `REQ-${Date.now().toString().slice(-10)}`;
    const status = 'Aguardando aprovação do gestor';

    const [result] = await conn.query(
      `INSERT INTO requisicao
       (numero_requisicao, requisitante_id, setor_id, finalidade,
        ordem_producao, matricula_usuario_epi, data_necessidade,
        justificativa, valor_total_estimado, status_requisicao)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        numeroReq,
        usuarioId,
        setorId,
        finalidade,
        valorBody(b, 'ordemProducao', 'ordem_producao', 'order') || null,
        valorBody(b, 'matriculaEpi', 'matricula_usuario_epi', 'epiRegistration') || null,
        dataNecessidade,
        justificativa,
        total,
        status
      ]
    );

    const requisicaoId = result.insertId;

    for (const item of itensValidados) {
      await conn.query(
        `INSERT INTO requisicao_item
         (requisicao_id, material_id, quantidade_solicitada)
         VALUES (?, ?, ?)`,
        [requisicaoId, item.materialId, item.quantidade]
      );
    }

    await registrarHistorico(conn, requisicaoId, usuarioId, null, status, 'Requisição criada.');
    await registrarLog(conn, usuarioId, 'requisicao', requisicaoId, 'CADASTRO', null, { numeroReq, total });

    const [gestores] = await conn.query(
      `SELECT id_usuario FROM usuario
       WHERE perfil_acesso = 'Gestor de area'
       AND setor_id = ? AND status_usuario = 'Ativo'`,
      [setorId]
    );

    for (const gestor of gestores) {
      await notificar(conn, gestor.id_usuario, `Nova requisição ${numeroReq} aguardando aprovação.`, `requisicao:${requisicaoId}`);
    }

    await conn.commit();

    res.status(201).json({
      mensagem: 'Requisição cadastrada com sucesso.',
      id: requisicaoId,
      numero: numeroReq,
      status
    });
  } catch (err) {
    await conn.rollback();
    erro(res, err, 'Erro ao cadastrar requisição.');
  } finally {
    conn.release();
  }
});

// APROVAR OU REPROVAR REQUISIÇÃO
app.post('/api/requisicoes/:id/aprovar', async (req, res) => {
  const conn = await db.getConnection();

  try {
    await conn.beginTransaction();

    const id = numero(req.params.id);
    const b = req.body;
    const usuarioId = numero(valorBody(b, 'usuarioId', 'aprovadorId', 'usuario_id'));
    const parecer = String(valorBody(b, 'parecer', 'decisao') || 'Aprovado');
    const justificativa = valorBody(b, 'justificativa', 'justificativa_parecer', 'comentario') || null;

    const [reqs] = await conn.query(
      'SELECT * FROM requisicao WHERE id_requisicao = ? FOR UPDATE',
      [id]
    );

    if (!reqs.length || !usuarioId) {
      await conn.rollback();
      return res.status(404).json({ erro: 'Requisição ou usuário não encontrado.' });
    }

    const requisicao = reqs[0];
    const [usuarios] = await conn.query(
      'SELECT * FROM usuario WHERE id_usuario = ? AND status_usuario = "Ativo"',
      [usuarioId]
    );

    if (!usuarios.length) {
      await conn.rollback();
      return res.status(400).json({ erro: 'Aprovador não encontrado ou inativo.' });
    }

    const aprovador = usuarios[0];
    const perfil = aprovador.perfil_acesso;

    if (!['Gestor de area', 'Coordenador de suprimentos', 'Administrador'].includes(perfil)) {
      await conn.rollback();
      return res.status(403).json({ erro: 'Este perfil não pode aprovar requisições.' });
    }

    const [aprovacoes] = await conn.query(
      'SELECT MAX(nivel_aprovacao) AS nivel FROM requisicao_aprovacao WHERE requisicao_id = ?',
      [id]
    );

    const nivelAnterior = numero(aprovacoes[0].nivel);
    const nivel = perfil === 'Coordenador de suprimentos' ? 2 : 1;

    if (nivel === 1 && perfil !== 'Administrador' && aprovador.setor_id !== requisicao.setor_id) {
      await conn.rollback();
      return res.status(403).json({ erro: 'O gestor só pode aprovar requisições do próprio setor.' });
    }

    if (nivel === 2 && nivelAnterior < 1 && perfil !== 'Administrador') {
      await conn.rollback();
      return res.status(400).json({ erro: 'A requisição precisa da aprovação do gestor primeiro.' });
    }

    const parecerNormalizado = parecer.toLowerCase();
    const reprovou = ['reprovado', 'rejeitado', 'recusado'].includes(parecerNormalizado);

    const [jaExiste] = await conn.query(
      `SELECT id_aprovacao FROM requisicao_aprovacao
       WHERE requisicao_id = ? AND nivel_aprovacao = ?`,
      [id, nivel]
    );

    if (jaExiste.length) {
      await conn.rollback();
      return res.status(400).json({ erro: 'Esta etapa da requisição já foi avaliada.' });
    }

    await conn.query(
      `INSERT INTO requisicao_aprovacao
       (requisicao_id, nivel_aprovacao, aprovador_id, parecer, justificativa_parecer, data_parecer)
       VALUES (?, ?, ?, ?, ?, NOW())`,
      [id, nivel, usuarioId, reprovou ? 'Reprovado' : 'Aprovado', justificativa]
    );

    let novoStatus;

    if (reprovou) {
      novoStatus = 'Reprovada';
    } else if (perfil === 'Administrador') {
      novoStatus = 'Aprovada';
    } else if (nivel === 1 && numero(requisicao.valor_total_estimado) > 5000) {
      novoStatus = 'Aguardando coordenador';
    } else {
      novoStatus = 'Aprovada';
    }

    await conn.query(
      'UPDATE requisicao SET status_requisicao = ? WHERE id_requisicao = ?',
      [novoStatus, id]
    );

    await registrarHistorico(
      conn, id, usuarioId, requisicao.status_requisicao, novoStatus,
      justificativa || (reprovou ? 'Requisição reprovada.' : 'Requisição aprovada.')
    );

    await registrarLog(conn, usuarioId, 'requisicao', id, reprovou ? 'REPROVACAO' : 'APROVACAO', requisicao.status_requisicao, novoStatus);

    if (novoStatus === 'Aguardando coordenador') {
      const [coordenadores] = await conn.query(
        `SELECT id_usuario FROM usuario
         WHERE perfil_acesso = 'Coordenador de suprimentos'
         AND status_usuario = 'Ativo'`
      );

      for (const c of coordenadores) {
        await notificar(conn, c.id_usuario, `A requisição ${requisicao.numero_requisicao} aguarda sua aprovação.`, `requisicao:${id}`);
      }
    } else {
      await notificar(conn, requisicao.requisitante_id, `A requisição ${requisicao.numero_requisicao} foi ${reprovou ? 'reprovada' : 'aprovada'}.`, `requisicao:${id}`);
    }

    await conn.commit();
    res.json({ mensagem: 'Avaliação registrada.', status: novoStatus });
  } catch (err) {
    await conn.rollback();
    erro(res, err, 'Erro ao avaliar requisição.');
  } finally {
    conn.release();
  }
});

// SEPARAÇÃO
app.post('/api/requisicoes/:id/separacao', async (req, res) => {
  const conn = await db.getConnection();

  try {
    await conn.beginTransaction();

    const id = numero(req.params.id);
    const b = req.body;
    const usuarioId = numero(valorBody(b, 'usuarioId', 'almoxarifeId', 'usuario_id'));
    const itens = valorBody(b, 'itens', 'items') || [];

    const [reqs] = await conn.query(
      'SELECT * FROM requisicao WHERE id_requisicao = ? FOR UPDATE',
      [id]
    );

    if (!reqs.length) {
      await conn.rollback();
      return res.status(404).json({ erro: 'Requisição não encontrada.' });
    }

    const requisicao = reqs[0];

    if (!['Aprovada', 'Em separação'].includes(requisicao.status_requisicao)) {
      await conn.rollback();
      return res.status(400).json({ erro: 'Esta requisição ainda não está liberada para separação.' });
    }

    if (usuarioId) {
      const [almox] = await conn.query(
        'SELECT id_usuario FROM usuario WHERE id_usuario = ? AND status_usuario = "Ativo"',
        [usuarioId]
      );
      if (!almox.length) {
        await conn.rollback();
        return res.status(400).json({ erro: 'Almoxarife não encontrado.' });
      }
    }

    if (itens.length) {
      for (const item of itens) {
        const itemId = numero(valorBody(item, 'idItem', 'id_item', 'itemId'));
        const quantidade = numero(valorBody(item, 'quantidadeSeparada', 'quantidade_separada', 'separated', 'quantidade'));

        if (!itemId || quantidade < 0) continue;

        const [atual] = await conn.query(
          'SELECT * FROM requisicao_item WHERE id_item = ? AND requisicao_id = ?',
          [itemId, id]
        );

        if (!atual.length) continue;

        const limite = atual[0].quantidade_aprovada == null
          ? numero(atual[0].quantidade_solicitada)
          : numero(atual[0].quantidade_aprovada);

        if (quantidade > limite) {
          await conn.rollback();
          return res.status(400).json({ erro: 'A quantidade separada não pode superar a quantidade aprovada.' });
        }

        await conn.query(
          'UPDATE requisicao_item SET quantidade_separada = ? WHERE id_item = ?',
          [quantidade, itemId]
        );
      }
    }

    const [itensReq] = await conn.query(
      'SELECT * FROM requisicao_item WHERE requisicao_id = ?',
      [id]
    );

    const completa = itensReq.length > 0 && itensReq.every(item => {
      const limite = item.quantidade_aprovada == null
        ? numero(item.quantidade_solicitada)
        : numero(item.quantidade_aprovada);
      return numero(item.quantidade_separada) >= limite;
    });

    const novoStatus = completa ? 'Pronta para retirada' : 'Em separação';

    await conn.query(
      `UPDATE requisicao
       SET status_requisicao = ?, almoxarife_id = ?, data_separacao = NOW()
       WHERE id_requisicao = ?`,
      [novoStatus, usuarioId || requisicao.almoxarife_id, id]
    );

    await registrarHistorico(conn, id, usuarioId || requisicao.requisitante_id, requisicao.status_requisicao, novoStatus, 'Separação atualizada.');
    await registrarLog(conn, usuarioId, 'requisicao', id, 'SEPARACAO', requisicao.status_requisicao, novoStatus);
    await notificar(conn, requisicao.requisitante_id, `A requisição ${requisicao.numero_requisicao} está ${novoStatus.toLowerCase()}.`, `requisicao:${id}`);

    await conn.commit();
    res.json({ mensagem: 'Separação registrada.', status: novoStatus });
  } catch (err) {
    await conn.rollback();
    erro(res, err, 'Erro ao registrar separação.');
  } finally {
    conn.release();
  }
});

// ENTREGA
app.post('/api/requisicoes/:id/entrega', async (req, res) => {
  const conn = await db.getConnection();

  try {
    await conn.beginTransaction();

    const id = numero(req.params.id);
    const b = req.body;
    const usuarioId = numero(valorBody(b, 'usuarioId', 'almoxarifeId', 'entregue_por_id'));
    const matricula = valorBody(b, 'matricula', 'matriculaRecebedor', 'matricula_recebedor');
    const pin = String(valorBody(b, 'pin', 'senhaPin', 'codigo') || '');

    if (!matricula || !pin) {
      await conn.rollback();
      return res.status(400).json({ erro: 'Informe a matrícula e o PIN do recebedor.' });
    }

    const [reqs] = await conn.query(
      'SELECT * FROM requisicao WHERE id_requisicao = ? FOR UPDATE',
      [id]
    );

    if (!reqs.length) {
      await conn.rollback();
      return res.status(404).json({ erro: 'Requisição não encontrada.' });
    }

    const requisicao = reqs[0];

    if (requisicao.status_requisicao !== 'Pronta para retirada') {
      await conn.rollback();
      return res.status(400).json({ erro: 'A requisição ainda não está pronta para retirada.' });
    }

    const [recebedores] = await conn.query(
      `SELECT id_usuario, matricula, pin_hash
       FROM usuario
       WHERE matricula = ? AND status_usuario = 'Ativo'`,
      [matricula]
    );

    if (!recebedores.length || !recebedores[0].pin_hash) {
      await conn.rollback();
      return res.status(401).json({ erro: 'Recebedor não encontrado ou sem PIN cadastrado.' });
    }

    const pinCorreto = await bcrypt.compare(pin, recebedores[0].pin_hash);

    if (!pinCorreto) {
      await conn.rollback();
      return res.status(401).json({ erro: 'PIN inválido.' });
    }

    const recebedor = recebedores[0];

    const [itens] = await conn.query(
      `SELECT ri.*, m.estoque_atual, m.descricao_material
       FROM requisicao_item ri
       INNER JOIN material m ON m.id_material = ri.material_id
       WHERE ri.requisicao_id = ? FOR UPDATE`,
      [id]
    );

    for (const item of itens) {
      const quantidade = numero(item.quantidade_separada);

      if (quantidade <= 0) continue;

      if (numero(item.estoque_atual) < quantidade) {
        await conn.rollback();
        return res.status(400).json({ erro: `Estoque insuficiente para ${item.descricao_material}.` });
      }

      const saldo = numero(item.estoque_atual) - quantidade;

      await conn.query(
        'UPDATE material SET estoque_atual = ? WHERE id_material = ?',
        [saldo, item.material_id]
      );

      await conn.query(
        `UPDATE requisicao_item
         SET quantidade_entregue = ?
         WHERE id_item = ?`,
        [quantidade, item.id_item]
      );

      await conn.query(
        `INSERT INTO movimento_estoque
         (material_id, tipo_movimento, quantidade, documento_referencia,
          requisicao_id, motivo_movimento, usuario_id, saldo_apos)
         VALUES (?, 'Saída', ?, ?, ?, ?, ?, ?)`,
        [
          item.material_id,
          quantidade,
          requisicao.numero_requisicao,
          id,
          'Entrega de requisição',
          usuarioId || requisicao.almoxarife_id || requisicao.requisitante_id,
          saldo
        ]
      );
    }

    await conn.query(
      `UPDATE requisicao
       SET status_requisicao = 'Entregue',
           data_entrega = NOW(),
           matricula_recebedor = ?,
           entregue_por_id = ?
       WHERE id_requisicao = ?`,
      [
        recebedor.matricula,
        usuarioId || requisicao.almoxarife_id || requisicao.requisitante_id,
        id
      ]
    );

    const responsavel = usuarioId || requisicao.almoxarife_id || requisicao.requisitante_id;

    await registrarHistorico(conn, id, responsavel, requisicao.status_requisicao, 'Entregue', 'Entrega confirmada com PIN.');
    await registrarLog(conn, responsavel, 'requisicao', id, 'ENTREGA', requisicao.status_requisicao, 'Entregue');
    await notificar(conn, requisicao.requisitante_id, `A requisição ${requisicao.numero_requisicao} foi entregue.`, `requisicao:${id}`);

    await conn.commit();
    res.json({ mensagem: 'Entrega registrada com sucesso.', status: 'Entregue' });
  } catch (err) {
    await conn.rollback();
    erro(res, err, 'Erro ao registrar entrega.');
  } finally {
    conn.release();
  }
});

// MOVIMENTAÇÕES - LISTAR
app.get('/api/movimentacoes', async (req, res) => {
  try {
    const [rows] = await db.query(
      `SELECT me.*, m.codigo_material, m.descricao_material,
              m.unidade_medida, u.nome_completo AS usuario_nome,
              r.numero_requisicao
       FROM movimento_estoque me
       INNER JOIN material m ON m.id_material = me.material_id
       INNER JOIN usuario u ON u.id_usuario = me.usuario_id
       LEFT JOIN requisicao r ON r.id_requisicao = me.requisicao_id
       ORDER BY me.data_movimento DESC`
    );
    res.json(rows);
  } catch (err) {
    erro(res, err, 'Erro ao carregar movimentações.');
  }
});

// MOVIMENTAÇÕES - CADASTRAR
app.post('/api/movimentacoes', async (req, res) => {
  const conn = await db.getConnection();

  try {
    await conn.beginTransaction();

    const b = req.body;
    const materialId = numero(valorBody(b, 'materialId', 'material_id'));
    const usuarioId = numero(valorBody(b, 'usuarioId', 'usuario_id'));
    const quantidade = numero(valorBody(b, 'quantidade', 'qty'));
    const tipo = String(valorBody(b, 'tipo', 'tipo_movimento') || 'Entrada');
    const motivo = valorBody(b, 'motivo', 'motivo_movimento', 'observacao') || null;
    const documento = valorBody(b, 'documento', 'documento_referencia') || null;
    const custoEntrada = numero(valorBody(b, 'custoUnitario', 'custo_unitario_entrada'));

    if (!materialId || !usuarioId || quantidade <= 0) {
      await conn.rollback();
      return res.status(400).json({ erro: 'Informe material, usuário e quantidade válida.' });
    }

    if (!['Entrada', 'Saída', 'Ajuste'].includes(tipo)) {
      await conn.rollback();
      return res.status(400).json({ erro: 'Tipo de movimentação inválido.' });
    }

    const [materiais] = await conn.query(
      'SELECT * FROM material WHERE id_material = ? FOR UPDATE',
      [materialId]
    );

    if (!materiais.length) {
      await conn.rollback();
      return res.status(404).json({ erro: 'Material não encontrado.' });
    }

    const material = materiais[0];
    let saldo = numero(material.estoque_atual);

    if (tipo === 'Entrada') saldo += quantidade;
    if (tipo === 'Saída') saldo -= quantidade;
    if (tipo === 'Ajuste') saldo = quantidade;

    if (saldo < 0) {
      await conn.rollback();
      return res.status(400).json({ erro: 'Estoque insuficiente para esta saída.' });
    }

    await conn.query(
      'UPDATE material SET estoque_atual = ? WHERE id_material = ?',
      [saldo, materialId]
    );

    await conn.query(
      `INSERT INTO movimento_estoque
       (material_id, tipo_movimento, quantidade, custo_unitario_entrada,
        documento_referencia, motivo_movimento, usuario_id, saldo_apos)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        materialId,
        tipo,
        quantidade,
        tipo === 'Entrada' ? custoEntrada : null,
        documento,
        motivo,
        usuarioId,
        saldo
      ]
    );

    await registrarLog(conn, usuarioId, 'material', materialId, 'MOVIMENTACAO', material.estoque_atual, saldo);

    await conn.commit();
    res.status(201).json({ mensagem: 'Movimentação registrada.', saldo });
  } catch (err) {
    await conn.rollback();
    erro(res, err, 'Erro ao registrar movimentação.');
  } finally {
    conn.release();
  }
});

// USUÁRIOS - LISTAR
app.get('/api/usuarios', async (req, res) => {
  try {
    const [rows] = await db.query(
      `SELECT u.*, s.nome_setor, s.sigla_setor
       FROM usuario u
       LEFT JOIN setor s ON s.id_setor = u.setor_id
       ORDER BY u.nome_completo`
    );
    res.json(rows.map(usuarioPublico));
  } catch (err) {
    erro(res, err, 'Erro ao carregar usuários.');
  }
});

// USUÁRIOS - CADASTRAR
app.post('/api/usuarios', async (req, res) => {
  try {
    const b = req.body;
    const nome = valorBody(b, 'nome', 'nome_completo');
    const matricula = b.matricula;
    const email = b.email;
    const senha = b.senha || '123456';
    const perfil = perfilBanco(valorBody(b, 'perfil', 'perfil_acesso'));
    const setorId = valorBody(b, 'setorId', 'setor_id') || null;
    const pin = String(valorBody(b, 'pin', 'PIN') || '');

    if (!nome || !matricula || !email || !perfil) {
      return res.status(400).json({ erro: 'Preencha nome, matrícula, e-mail e perfil.' });
    }

    if (!Object.values(perfis).includes(perfil)) {
      return res.status(400).json({ erro: 'Perfil de acesso inválido.' });
    }

    if (pin && !/^\d{4}$/.test(pin)) {
      return res.status(400).json({ erro: 'O PIN deve conter exatamente 4 números.' });
    }

    const senhaHash = await bcrypt.hash(String(senha), 10);
    const pinHash = pin ? await bcrypt.hash(pin, 10) : null;

    const [result] = await db.query(
      `INSERT INTO usuario
       (nome_completo, matricula, email, senha_hash, pin_hash,
        telefone_ramal, setor_id, cargo, perfil_acesso, status_usuario)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'Ativo')`,
      [
        nome,
        matricula,
        email,
        senhaHash,
        pinHash,
        valorBody(b, 'telefone', 'telefone_ramal') || null,
        setorId,
        b.cargo || null,
        perfil
      ]
    );

    res.status(201).json({
      mensagem: 'Usuário cadastrado com sucesso.',
      id: result.insertId
    });
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') {
      return res.status(409).json({ erro: 'Matrícula ou e-mail já cadastrado.' });
    }
    erro(res, err, 'Erro ao cadastrar usuário.');
  }
});

// SETORES - LISTAR
app.get('/api/setores', async (req, res) => {
  try {
    const [rows] = await db.query(
      `SELECT s.*, u.nome_completo AS gestor_nome
       FROM setor s
       LEFT JOIN usuario u ON u.id_usuario = s.gestor_id
       ORDER BY s.nome_setor`
    );
    res.json(rows);
  } catch (err) {
    erro(res, err, 'Erro ao carregar setores.');
  }
});

// SETORES - CADASTRAR
app.post('/api/setores', async (req, res) => {
  try {
    const b = req.body;
    const nome = valorBody(b, 'nome', 'nome_setor');
    const sigla = valorBody(b, 'sigla', 'sigla_setor');
    const centro = valorBody(b, 'centroCusto', 'centro_custo');

    if (!nome || !sigla || !centro) {
      return res.status(400).json({ erro: 'Informe nome, sigla e centro de custo.' });
    }

    const [result] = await db.query(
      `INSERT INTO setor
       (nome_setor, sigla_setor, centro_custo, gestor_id, status_setor)
       VALUES (?, ?, ?, ?, 'Ativo')`,
      [
        nome,
        sigla,
        centro,
        valorBody(b, 'gestorId', 'gestor_id') || null
      ]
    );

    res.status(201).json({
      mensagem: 'Setor cadastrado com sucesso.',
      id: result.insertId
    });
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') {
      return res.status(409).json({ erro: 'Já existe um setor com esse nome ou sigla.' });
    }
    erro(res, err, 'Erro ao cadastrar setor.');
  }
});

// ROTA INICIAL
app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

// TRATAMENTO DE ROTAS NÃO ENCONTRADAS
app.use('/api', (req, res) => {
  res.status(404).json({ erro: 'Rota da API não encontrada.' });
});

// TRATAMENTO GERAL DE ERROS
app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).json({ erro: 'Erro interno no servidor.' });
});

app.listen(PORT, () => {
  console.log(`SRM iniciado em http://localhost:${PORT}`);
});
