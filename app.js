
const $=s=>document.querySelector(s);
const money=n=>Number(n||0).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
const today=()=>new Date().toISOString().slice(0,10);
const fmtDate=d=>d?new Date(String(d).slice(0,10)+'T12:00:00').toLocaleDateString('pt-BR'):'—';
const uid=()=>Date.now().toString(36)+Math.random().toString(36).slice(2,7);

const profiles={
 admin:'Administrador',
 requester:'Requisitante',
 manager:'Gestor de área',
 store:'Almoxarife',
 coordinator:'Coordenador de suprimentos'
};

let db={users:[],sectors:[],materials:[],requests:[],movements:[],logs:[]};
let currentUser=null,currentPage='dashboard',itemDraft=[];

async function api(url,method='GET',body=null){
 const options={method,headers:{'Content-Type':'application/json'}};
 if(body!==null)options.body=JSON.stringify(body);
 const response=await fetch(url,options);
 const data=await response.json().catch(()=>({}));
 if(!response.ok)throw new Error(data.erro||data.mensagem||'Não foi possível concluir a operação.');
 return data;
}

function toast(msg){
 const t=$('#toast');
 if(!t)return;
 t.textContent=msg;
 t.classList.add('show');
 setTimeout(()=>t.classList.remove('show'),2600);
}

function initials(name){
 return (name||'AV').split(' ').slice(0,2).map(x=>x[0]).join('').toUpperCase();
}

function userById(id){return db.users.find(x=>String(x.id)===String(id));}
function sectorById(id){return db.sectors.find(x=>String(x.id)===String(id));}
function materialById(id){return db.materials.find(x=>String(x.id)===String(id));}

function statusBadge(s){
 let c=['Aprovada','Pronta para retirada','Entregue','Finalizada'].includes(s)?'green':
 ['Enviada','Aguardando aprovação do gestor','Aguardando coordenador','Em separação','Entregue parcialmente'].includes(s)?'orange':
 ['Reprovada','Cancelada'].includes(s)?'red':'blue';
 return `<span class="badge ${c}">${s||'—'}</span>`;
}

function can(page){
 if(!currentUser)return false;
 const map={
  dashboard:['admin','requester','manager','store','coordinator'],
  requests:['admin','requester','manager','store','coordinator'],
  'new-request':['requester','manager','coordinator'],
  approvals:['manager','coordinator','admin'],
  separation:['store','coordinator'],
  materials:['admin','requester','manager','store','coordinator'],
  movements:['store','coordinator'],
  users:['admin'],
  sectors:['admin']
 };
 return (map[page]||[]).includes(currentUser.role);
}

function visibleRequests(){
 let list=db.requests;
 if(currentUser.role==='requester')list=list.filter(x=>String(x.userId)===String(currentUser.id));
 if(currentUser.role==='manager')list=list.filter(x=>String(x.sectorId)===String(currentUser.sectorId));
 return list;
}

async function carregarMateriais(){
 const rows=await api('/api/materiais');
 db.materials=rows.map(m=>({
  id:Number(m.id_material),code:m.codigo_material,name:m.descricao_material,
  category:m.categoria_material,unit:m.unidade_medida,location:m.localizacao_estoque,
  min:Number(m.estoque_minimo),stock:Number(m.estoque_atual),
  cost:Number(m.custo_unitario),active:m.status_material==='Ativo'
 }));
}

async function carregarRequisicoes(){
 const rows=await api('/api/requisicoes');
 db.requests=rows.map(r=>({
  id:String(r.id_requisicao),number:r.numero_requisicao,
  userId:Number(r.requisitante_id),userName:r.requisitante_nome,
  sectorId:Number(r.setor_id),sectorName:r.setor_nome,
  sectorCode:r.setor_sigla,purpose:r.finalidade,order:r.ordem_producao,
  epiRegistration:r.matricula_usuario_epi,
  needDate:String(r.data_necessidade).slice(0,10),
  justification:r.justificativa,status:r.status_requisicao,
  created:r.data_requisicao,total:Number(r.valor_total_estimado),
  items:(r.itens||[]).map(i=>({
   idItem:Number(i.id_item),materialId:Number(i.material_id),
   qty:Number(i.quantidade_solicitada),
   approved:Number(i.quantidade_aprovada??i.quantidade_solicitada),
   separated:Number(i.quantidade_separada||0),
   delivered:Number(i.quantidade_entregue||0),
   cost:Number(i.custo_unitario),materialName:i.descricao_material,
   stock:Number(i.estoque_atual),unit:i.unidade_medida
  })),
  approvals:[]
 }));
}

async function carregarUsuarios(){
 const rows=await api('/api/usuarios');
 db.users=rows.map(u=>({
  id:Number(u.id),name:u.nome,email:u.email,registration:u.matricula,
  role:u.perfil,sectorId:u.setorId,active:u.status==='Ativo',
  cargo:u.cargo,telefone:u.telefone
 }));
}

async function carregarSetores(){
 const rows=await api('/api/setores');
 db.sectors=rows.map(s=>({
  id:Number(s.id_setor),name:s.nome_setor,code:s.sigla_setor,
  cost:s.centro_custo,managerId:s.gestor_id,
  managerName:s.gestor_nome,active:s.status_setor==='Ativo'
 }));
}

async function carregarMovimentacoes(){
 const rows=await api('/api/movimentacoes');
 db.movements=rows.map(m=>({
  id:m.id_movimento,materialId:Number(m.material_id),
  materialName:m.descricao_material,code:m.codigo_material,
  type:m.tipo_movimento,qty:Number(m.quantidade),
  balance:Number(m.saldo_apos),user:m.usuario_nome,
  reason:m.motivo_movimento||m.documento_referencia,
  date:m.data_movimento
 }));
}

async function carregarTudo(){
 await Promise.all([
  carregarMateriais(),carregarRequisicoes(),
  carregarUsuarios(),carregarSetores(),carregarMovimentacoes()
 ]);
}

function init(){
 $('#todayLabel').textContent=new Date().toLocaleDateString('pt-BR',{
  weekday:'short',day:'2-digit',month:'short',year:'numeric'
 });
 $('#loginForm').addEventListener('submit',login);
 $('#logoutBtn').addEventListener('click',logout);
 $('#navigation').addEventListener('click',e=>{
  const b=e.target.closest('[data-page]');
  if(b)navigate(b.dataset.page);
 });
 $('#pageContent').addEventListener('click',handleClick);
 $('#pageContent').addEventListener('submit',handleSubmit);
 $('#pageContent').addEventListener('change',handleChange);
 $('#modalRoot').addEventListener('click',e=>{
  if(e.target.dataset.close!==undefined)closeModal();
 });
 $('#modalRoot').addEventListener('submit',handleModalSubmit);
}

async function login(e){
 e.preventDefault();
 const email=$('#loginEmail').value.trim().toLowerCase();
 const senha=$('#loginPassword').value;
 const erro=$('#loginError');
 erro.textContent='';
 try{
  const dados=await api('/api/login','POST',{email,senha});
  const u=dados.usuario;
  currentUser={
   id:Number(u.id),name:u.nome,email:u.email,
   registration:u.matricula,role:u.perfil,
   sectorId:u.setorId,sector:u.setor,
   sectorCode:u.siglaSetor,cargo:u.cargo
  };
  await carregarTudo();
  $('#loginView').classList.add('hidden');
  $('#appView').classList.remove('hidden');
  $('#sideUserName').textContent=currentUser.name;
  $('#sideUserRole').textContent=profiles[currentUser.role]||currentUser.role;
  $('#userInitials').textContent=initials(currentUser.name);
  $('#topInitials').textContent=initials(currentUser.name);
  document.querySelectorAll('.nav-item').forEach(b=>{
   b.classList.toggle('hidden',!can(b.dataset.page));
  });
  navigate('dashboard');
 }catch(err){
  console.error(err);
  erro.textContent=err.message||'Não foi possível conectar ao servidor.';
 }
}

function logout(){
 currentUser=null;
 db={users:[],sectors:[],materials:[],requests:[],movements:[],logs:[]};
 $('#appView').classList.add('hidden');
 $('#loginView').classList.remove('hidden');
 $('#loginPassword').value='';
}

function navigate(page){
 if(!can(page)){toast('Seu perfil não possui acesso a esta área.');return;}
 currentPage=page;
 document.querySelectorAll('.nav-item').forEach(b=>{
  b.classList.toggle('active',b.dataset.page===page);
 });
 const titles={
  dashboard:'Painel geral',requests:'Requisições',
  'new-request':'Nova requisição',approvals:'Aprovações',
  separation:'Separação e entrega',materials:'Materiais',
  movements:'Movimentações de estoque',users:'Usuários',sectors:'Setores'
 };
 $('#pageTitle').textContent=titles[page];
 render();
}

function render(){
 const pages={
  dashboard:dashboardPage,requests:requestsPage,
  'new-request':newRequestPage,approvals:approvalsPage,
  separation:separationPage,materials:materialsPage,
  movements:movementsPage,users:usersPage,sectors:sectorsPage
 };
 $('#pageContent').innerHTML=pages[currentPage]();
}

function requestValue(r){
 return r.total!==undefined?Number(r.total)||0:
 (r.items||[]).reduce((a,i)=>a+Number(i.qty||0)*Number(i.cost||0),0);
}

function requestTable(list){
 if(!list.length)return '<div class="empty">Nenhuma requisição cadastrada.</div>';
 return `<div class="table-wrap"><table>
 <thead><tr><th>Nº requisição</th><th>Solicitante</th><th>Setor</th><th>Necessidade</th><th>Valor</th><th>Status</th></tr></thead>
 <tbody>${list.map(r=>`<tr>
 <td><strong>${r.number}</strong></td>
 <td>${r.userName||userById(r.userId)?.name||'—'}</td>
 <td>${r.sectorCode||sectorById(r.sectorId)?.code||'—'}</td>
 <td>${fmtDate(r.needDate)}</td><td>${money(requestValue(r))}</td>
 <td>${statusBadge(r.status)}</td></tr>`).join('')}</tbody></table></div>`;
}

function dashboardPage(){
 const req=visibleRequests();
 const pending=req.filter(x=>!['Finalizada','Entregue','Reprovada','Cancelada'].includes(x.status)).length;
 const critical=db.materials.filter(x=>x.active&&x.stock<x.min);
 const total=db.materials.reduce((a,x)=>a+x.stock*x.cost,0);
 const recent=req.slice().sort((a,b)=>String(b.created).localeCompare(String(a.created))).slice(0,6);
 return `<section class="grid">
 <div class="stat"><div class="stat-top">Requisições ativas <span class="stat-icon">▤</span></div><strong>${pending}</strong><small>Demandas em andamento</small></div>
 <div class="stat"><div class="stat-top">Materiais cadastrados <span class="stat-icon">▥</span></div><strong>${db.materials.filter(x=>x.active).length}</strong><small>Itens ativos no almoxarifado</small></div>
 <div class="stat"><div class="stat-top">Itens críticos <span class="stat-icon">!</span></div><strong>${critical.length}</strong><small>Abaixo do estoque mínimo</small></div>
 <div class="stat"><div class="stat-top">Valor em estoque <span class="stat-icon">R$</span></div><strong style="font-size:21px">${money(total)}</strong><small>Estimativa pelo custo unitário</small></div>
 </section>
 <div class="content-grid">
 <section class="panel"><div class="panel-head"><div><h3>Requisições recentes</h3><div class="subtext">Acompanhamento das últimas demandas</div></div><button class="btn secondary" data-go="requests">Ver todas</button></div>${requestTable(recent)}</section>
 <section class="panel"><div class="panel-head"><div><h3>Materiais críticos</h3><div class="subtext">Estoque abaixo do mínimo</div></div></div>
 ${critical.length?critical.map(m=>`<div style="padding:12px 0;border-bottom:1px solid var(--line);display:flex;justify-content:space-between;gap:10px"><div><b style="font-size:12px">${m.name}</b><div class="subtext">${m.code} • ${m.location}</div></div><div style="text-align:right"><b style="color:var(--red)">${m.stock} ${m.unit}</b><div class="subtext">Mínimo: ${m.min}</div></div></div>`).join(''):'<div class="empty">Nenhum material abaixo do mínimo.</div>'}
 </section></div>
 <section class="panel"><div class="panel-head"><div><h3>Minhas pendências</h3><div class="subtext">Itens que aguardam acompanhamento</div></div></div>${pendingList()}</section>`;
}

function pendingList(){
 let list=[];
 if(currentUser.role==='manager')list=db.requests.filter(r=>['Enviada','Aguardando aprovação do gestor'].includes(r.status)&&String(r.sectorId)===String(currentUser.sectorId));
 if(currentUser.role==='coordinator')list=db.requests.filter(r=>r.status==='Aguardando coordenador');
 if(['store','coordinator'].includes(currentUser.role))list=list.concat(db.requests.filter(r=>['Aprovada','Em separação','Pronta para retirada'].includes(r.status)));
 if(currentUser.role==='requester')list=db.requests.filter(r=>String(r.userId)===String(currentUser.id)&&!['Finalizada','Entregue','Reprovada','Cancelada'].includes(r.status));
 return list.length?requestTable(list.slice(0,8)):'<div class="empty">Você não possui pendências no momento.</div>';
}

function requestsPage(){
 const list=visibleRequests();
 return `<section class="table-card"><div class="section-head"><div><h3>Consulta de requisições</h3><div class="subtext">Consulte o andamento e os dados das solicitações</div></div>${can('new-request')?'<button class="btn primary" data-go="new-request">＋ Nova requisição</button>':''}</div>
 <div class="toolbar"><div class="search"><input id="requestSearch" placeholder="Buscar por número ou solicitante..."></div>
 <select id="requestFilter"><option value="">Todos os status</option>${['Aguardando aprovação do gestor','Enviada','Aguardando coordenador','Aprovada','Reprovada','Em separação','Pronta para retirada','Entregue parcialmente','Entregue','Finalizada','Cancelada'].map(s=>`<option>${s}</option>`).join('')}</select></div>
 <div id="requestTable">${requestTable(list)}</div></section>`;
}

function newRequestPage(){
 itemDraft=[];
 return `<form id="requestForm">
 <section class="form-card"><div class="section-head"><div><h3>Dados da requisição</h3><div class="subtext">Preencha as informações para solicitar materiais ao almoxarifado</div></div><span class="badge blue">Nova RM</span></div>
 <div class="form-grid">
 <div class="field"><label>Finalidade *</label><select name="purpose" id="purpose" required><option value="">Selecione</option><option>Produção</option><option>Manutenção</option><option>EPI</option><option>Consumo administrativo</option></select></div>
 <div class="field"><label>Data de necessidade *</label><input name="needDate" type="date" min="${today()}" required></div>
 <div class="field" id="orderField" style="display:none"><label>Ordem de produção *</label><input name="order" maxlength="15"></div>
 <div class="field" id="epiField" style="display:none"><label>Matrícula do usuário do EPI *</label><input name="epiRegistration" maxlength="10"></div>
 <div class="field full-field"><label>Justificativa * (mínimo 10 caracteres)</label><textarea name="justification" minlength="10" maxlength="500" required></textarea></div>
 </div></section>
 <section class="form-card"><div class="section-head"><div><h3>Itens solicitados</h3><div class="subtext">Adicione de 1 a 30 materiais, sem repetir o mesmo item</div></div><button type="button" class="btn secondary" id="addItem">＋ Adicionar item</button></div>
 <div id="draftItems"></div><div class="notice">O valor estimado é calculado automaticamente com base no custo unitário cadastrado.</div>
 <div style="display:flex;justify-content:space-between;align-items:center"><span class="muted">Valor estimado total</span><strong id="draftTotal">${money(0)}</strong></div>
 <div class="form-actions"><button class="btn primary" type="submit">Enviar para aprovação</button></div></section></form>`;
}

function addDraftItem(){
 if(itemDraft.length>=30){toast('Limite de 30 itens por requisição.');return;}
 itemDraft.push({materialId:'',qty:1});
 renderDraftItems();
}

function renderDraftItems(){
 const root=$('#draftItems');
 if(!root)return;
 root.innerHTML=itemDraft.length?itemDraft.map((it,i)=>`<div class="item-row">
 <div class="field"><label>Material</label><select data-item="${i}" data-key="materialId"><option value="">Selecione o material</option>
 ${db.materials.filter(m=>m.active).map(m=>`<option value="${m.id}" ${String(it.materialId)===String(m.id)?'selected':''}>${m.code} — ${m.name} (${m.stock} ${m.unit})</option>`).join('')}</select></div>
 <div class="field"><label>Quantidade</label><input data-item="${i}" data-key="qty" type="number" min=".01" step=".01" value="${it.qty}"></div>
 <button type="button" class="mini-btn" data-remove-item="${i}">Remover</button></div>`).join(''):'<div class="empty">Clique em “Adicionar item” para incluir materiais.</div>';
 const total=itemDraft.reduce((a,it)=>a+(materialById(it.materialId)?.cost||0)*Number(it.qty||0),0);
 $('#draftTotal').textContent=money(total);
}

function approvalsPage(){
 const list=db.requests.filter(r=>{
  if(currentUser.role==='manager')return ['Enviada','Aguardando aprovação do gestor'].includes(r.status)&&String(r.sectorId)===String(currentUser.sectorId);
  return r.status==='Aguardando coordenador';
 });
 return `<section class="table-card"><div class="section-head"><div><h3>Fila de aprovações</h3><div class="subtext">Requisições que aguardam sua avaliação</div></div></div>
 ${list.length?list.map(r=>`<div class="panel" style="box-shadow:none;margin:12px 0"><div class="panel-head"><div><b>${r.number}</b> ${statusBadge(r.status)}<div class="subtext">${r.userName} • ${r.sectorName} • Necessidade: ${fmtDate(r.needDate)}</div></div><b>${money(requestValue(r))}</b></div>
 <div class="table-wrap"><table><thead><tr><th>Material</th><th>Solicitado</th><th>Estoque</th><th>Custo un.</th></tr></thead><tbody>${r.items.map(i=>`<tr><td>${i.materialName||'—'}</td><td>${i.qty}</td><td>${i.stock}</td><td>${money(i.cost)}</td></tr>`).join('')}</tbody></table></div>
 <div class="actions" style="margin-top:12px"><button class="btn primary" data-approve="${r.id}">Aprovar</button><button class="btn danger" data-reject="${r.id}">Reprovar</button></div></div>`).join(''):'<div class="empty">Não há requisições aguardando sua aprovação.</div>'}</section>`;
}

function separationPage(){
 const list=db.requests.filter(r=>['Aprovada','Em separação','Pronta para retirada','Entregue parcialmente'].includes(r.status));
 return `<section class="table-card"><div class="section-head"><div><h3>Operação do almoxarifado</h3><div class="subtext">Assuma, separe e registre a entrega dos materiais</div></div></div>
 ${list.length?list.map(r=>`<div class="panel" style="box-shadow:none;margin:12px 0"><div class="panel-head"><div><b>${r.number}</b> ${statusBadge(r.status)}<div class="subtext">${r.userName} • ${r.sectorName}</div></div><b>${money(requestValue(r))}</b></div>
 ${r.items.map(i=>`<div style="display:flex;justify-content:space-between;padding:8px 0;border-bottom:1px solid var(--line);font-size:11px"><span>${i.materialName||'—'}</span><span>Solic.: ${i.qty} • Separ.: ${i.separated} • Entregue: ${i.delivered}</span></div>`).join('')}
 <div class="actions" style="margin-top:12px">
 ${r.status==='Aprovada'?`<button class="btn primary" data-start="${r.id}">Assumir requisição</button>`:''}
 ${r.status==='Em separação'?`<button class="btn primary" data-separate="${r.id}">Registrar separação</button>`:''}
 ${r.status==='Pronta para retirada'?`<button class="btn primary" data-deliver="${r.id}">Confirmar entrega</button>`:''}
 ${r.status==='Entregue parcialmente'?`<button class="btn primary" data-separate="${r.id}">Continuar separação</button>`:''}
 </div></div>`).join(''):'<div class="empty">Nenhuma requisição na fila do almoxarifado.</div>'}</section>`;
}

function materialsPage(){
 return `<section class="table-card"><div class="section-head"><div><h3>Cadastro de materiais</h3><div class="subtext">Catálogo de itens disponíveis no almoxarifado</div></div>${['admin','coordinator'].includes(currentUser.role)?'<button class="btn primary" data-add-material>＋ Novo material</button>':''}</div>
 <div class="toolbar"><div class="search"><input id="materialSearch" placeholder="Buscar por código, descrição ou categoria..."></div></div>
 <div id="materialsTable">${materialsTable()}</div></section>`;
}

function materialsTableFiltrada(lista){
 return `<div class="table-wrap"><table><thead><tr><th>Código / Descrição</th><th>Categoria</th><th>Localização</th><th>Estoque</th><th>Mínimo</th><th>Custo unitário</th><th>Situação</th></tr></thead><tbody>
 ${lista.map(m=>`<tr><td><strong>${m.code}</strong><br>${m.name}</td><td>${m.category}</td><td>${m.location}</td><td>${m.stock} ${m.unit}</td><td>${m.min}</td><td>${money(m.cost)}</td><td>${m.stock<m.min?'<span class="badge red">Estoque crítico</span>':'<span class="badge green">Normal</span>'}</td></tr>`).join('')}
 </tbody></table>${lista.length?'':'<div class="empty">Nenhum material encontrado.</div>'}</div>`;
}
function materialsTable(){return materialsTableFiltrada(db.materials.filter(m=>m.active));}

function movementsPage(){
 return `<section class="table-card"><div class="section-head"><div><h3>Movimentações de estoque</h3><div class="subtext">Entradas, saídas e ajustes registrados no banco</div></div><button class="btn primary" data-add-movement>＋ Registrar movimento</button></div>
 ${db.movements.length?`<div class="table-wrap"><table><thead><tr><th>Data</th><th>Material</th><th>Tipo</th><th>Quantidade</th><th>Saldo após</th><th>Responsável</th><th>Motivo / Documento</th></tr></thead><tbody>
 ${db.movements.map(m=>`<tr><td>${new Date(m.date).toLocaleString('pt-BR')}</td><td>${m.materialName||materialById(m.materialId)?.name||'—'}</td><td>${m.type}</td><td>${m.qty}</td><td>${m.balance}</td><td>${m.user}</td><td>${m.reason||'—'}</td></tr>`).join('')}
 </tbody></table></div>`:'<div class="empty">Nenhuma movimentação registrada.</div>'}</section>`;
}

function usersPage(){
 return `<section class="table-card"><div class="section-head"><div><h3>Usuários do sistema</h3><div class="subtext">Gerenciamento de acessos e perfis</div></div><button class="btn primary" data-add-user>＋ Novo usuário</button></div>
 <div class="table-wrap"><table><thead><tr><th>Nome</th><th>Matrícula</th><th>E-mail</th><th>Setor</th><th>Perfil</th><th>Situação</th></tr></thead><tbody>
 ${db.users.map(u=>`<tr><td><strong>${u.name}</strong></td><td>${u.registration||'—'}</td><td>${u.email}</td><td>${sectorById(u.sectorId)?.name||'—'}</td><td>${profiles[u.role]||u.role}</td><td>${u.active?'<span class="badge green">Ativo</span>':'<span class="badge red">Inativo</span>'}</td></tr>`).join('')}
 </tbody></table></div></section>`;
}

function sectorsPage(){
 return `<section class="table-card"><div class="section-head"><div><h3>Setores e centros de custo</h3><div class="subtext">Áreas cadastradas na empresa</div></div><button class="btn primary" data-add-sector>＋ Novo setor</button></div>
 <div class="table-wrap"><table><thead><tr><th>Setor</th><th>Sigla</th><th>Centro de custo</th><th>Gestor</th><th>Situação</th></tr></thead><tbody>
 ${db.sectors.map(s=>`<tr><td><strong>${s.name}</strong></td><td>${s.code}</td><td>${s.cost}</td><td>${s.managerName||userById(s.managerId)?.name||'—'}</td><td>${s.active?'<span class="badge green">Ativo</span>':'<span class="badge red">Inativo</span>'}</td></tr>`).join('')}
 </tbody></table></div></section>`;
}

function modal(title,body){
 $('#modalRoot').innerHTML=`<div class="modal-backdrop" data-close><div class="modal"><div class="modal-head"><h3>${title}</h3><button class="close" data-close>✕</button></div>${body}</div></div>`;
}
function closeModal(){$('#modalRoot').innerHTML='';}

function handleClick(e){
 const b=e.target.closest('button');if(!b)return;
 if(b.dataset.go){navigate(b.dataset.go);return;}
 if(b.id==='addItem'){addDraftItem();return;}
 if(b.dataset.removeItem!==undefined){itemDraft.splice(Number(b.dataset.removeItem),1);renderDraftItems();return;}
 if(b.dataset.approve){decideRequest(b.dataset.approve,true);return;}
 if(b.dataset.reject){decideRequest(b.dataset.reject,false);return;}
 if(b.dataset.start){registrarInicioSeparacao(b.dataset.start);return;}
 if(b.dataset.separate){separationModal(b.dataset.separate);return;}
 if(b.dataset.deliver){deliveryModal(b.dataset.deliver);return;}
 if(b.hasAttribute('data-add-material')){materialModal();return;}
 if(b.hasAttribute('data-add-movement')){movementModal();return;}
 if(b.hasAttribute('data-add-user')){userModal();return;}
 if(b.hasAttribute('data-add-sector')){sectorModal();return;}
}

async function registrarInicioSeparacao(id){
 try{
  await api(`/api/requisicoes/${id}/separacao`,'POST',{usuarioId:currentUser.id,itens:[]});
  await carregarRequisicoes();
  toast('Requisição assumida.');
  render();
 }catch(err){toast(err.message);}
}

function handleChange(e){
 if(e.target.id==='purpose'){
  const v=e.target.value;
  $('#orderField').style.display=v==='Produção'?'block':'none';
  $('#epiField').style.display=v==='EPI'?'block':'none';
  $('#orderField').querySelector('input').required=v==='Produção';
  $('#epiField').querySelector('input').required=v==='EPI';
 }
 if(e.target.dataset.item!==undefined){
  const i=Number(e.target.dataset.item),k=e.target.dataset.key;
  itemDraft[i][k]=k==='qty'?Number(e.target.value):e.target.value;
  if(k==='materialId'&&itemDraft.some((x,j)=>j!==i&&String(x.materialId)===String(e.target.value))){
   toast('Este material já foi adicionado.');itemDraft[i][k]='';renderDraftItems();return;
  }
  renderDraftItems();
 }
 if(e.target.id==='requestSearch'||e.target.id==='requestFilter')filterRequests();
 if(e.target.id==='materialSearch'){
  const q=e.target.value.toLowerCase();
  $('#materialsTable').innerHTML=materialsTableFiltrada(db.materials.filter(m=>m.active&&(m.name.toLowerCase().includes(q)||m.code.toLowerCase().includes(q)||m.category.toLowerCase().includes(q))));
 }
}

function filterRequests(){
 let list=visibleRequests();
 const q=($('#requestSearch')?.value||'').toLowerCase();
 const s=$('#requestFilter')?.value||'';
 list=list.filter(r=>(String(r.number).toLowerCase().includes(q)||String(r.userName||'').toLowerCase().includes(q))&&(!s||r.status===s));
 $('#requestTable').innerHTML=requestTable(list);
}

async function handleSubmit(e){
 if(e.target.id!=='requestForm')return;
 e.preventDefault();
 if(!itemDraft.length||itemDraft.some(i=>!i.materialId||!i.qty||i.qty<=0)){
  toast('Adicione pelo menos um item e informe quantidades válidas.');return;
 }
 const f=new FormData(e.target),purpose=f.get('purpose');
 if(purpose==='Produção'&&!String(f.get('order')||'').trim()){toast('Informe a ordem de produção.');return;}
 if(purpose==='EPI'&&!String(f.get('epiRegistration')||'').trim()){toast('Informe a matrícula do usuário do EPI.');return;}
 if(!currentUser.sectorId){toast('Seu usuário não possui setor cadastrado.');return;}
 const botao=e.target.querySelector('button[type="submit"]');
 botao.disabled=true;botao.textContent='Enviando...';
 try{
  const result=await api('/api/requisicoes','POST',{
   usuarioId:currentUser.id,setorId:currentUser.sectorId,
   finalidade:purpose,ordemProducao:f.get('order')||null,
   matriculaEpi:f.get('epiRegistration')||null,
   dataNecessidade:f.get('needDate'),
   justificativa:String(f.get('justification')||'').trim(),
   itens:itemDraft.map(i=>({materialId:Number(i.materialId),quantidade:Number(i.qty)}))
  });
  await carregarRequisicoes();
  itemDraft=[];
  toast('Requisição '+result.numero+' cadastrada com sucesso!');
  navigate('requests');
 }catch(err){
  toast(err.message);
  botao.disabled=false;botao.textContent='Enviar para aprovação';
 }
}

function decideRequest(id,approve){
 if(!approve){
  modal('Reprovar requisição',`<form id="decisionForm" data-id="${id}" data-approve="false"><div class="field"><label>Justificativa obrigatória</label><textarea name="reason" minlength="5" required></textarea></div><div class="form-actions"><button class="btn danger">Confirmar reprovação</button></div></form>`);
  return;
 }
 registrarAprovacao(id,'Aprovado','');
}

async function registrarAprovacao(id,parecer,justificativa){
 try{
  const result=await api(`/api/requisicoes/${id}/aprovar`,'POST',{
   usuarioId:currentUser.id,parecer,justificativa
  });
  await carregarRequisicoes();
  closeModal();render();
  toast(result.status==='Aguardando coordenador'?'Encaminhada ao coordenador.':'Avaliação registrada.');
 }catch(err){toast(err.message);}
}

function separationModal(id){
 const r=db.requests.find(x=>x.id===String(id));if(!r)return;
 modal('Registrar separação',`<form id="separationForm" data-id="${id}">
 <div class="notice">Informe a quantidade separada de cada item. A quantidade não pode ultrapassar o aprovado nem o estoque disponível.</div>
 ${r.items.map((it,i)=>{
  const max=Math.min(it.approved-it.delivered,it.stock);
  return `<div class="field"><label>${it.materialName} — aprovado: ${it.approved} ${it.unit||''} • disponível: ${it.stock}</label><input type="number" name="q${i}" min="0" max="${max}" step=".01" value="${Math.max(0,max)}" required></div>
  <div class="field"><label>Motivo da divergência (se quantidade menor)</label><select name="reason${i}"><option value="">Não se aplica</option><option>Sem saldo</option><option>Item avariado</option><option>Localização errada</option><option>Outro</option></select></div>`;
 }).join('')}
 <div class="form-actions"><button class="btn primary">Salvar separação</button></div></form>`);
}

function deliveryModal(id){
 modal('Confirmar entrega',`<form id="deliveryForm" data-id="${id}">
 <div class="notice">O estoque será baixado após a confirmação da matrícula e do PIN do recebedor.</div>
 <div class="field"><label>Matrícula do recebedor *</label><input name="registration" required></div>
 <div class="field"><label>PIN pessoal de 4 dígitos *</label><input name="pin" type="password" inputmode="numeric" minlength="4" maxlength="4" pattern="[0-9]{4}" required></div>
 <div class="form-actions"><button class="btn primary">Confirmar e baixar estoque</button></div></form>`);
}

function materialModal(){
 modal('Novo material',`<form id="materialForm"><div class="form-grid">
 <div class="field"><label>Código *</label><input name="code" maxlength="20" required></div>
 <div class="field"><label>Descrição *</label><input name="name" maxlength="150" required></div>
 <div class="field"><label>Categoria *</label><select name="category">${['Matéria-prima','Fixadores','Consumível de solda','Tintas','Peça de reposição','EPI','Escritório','Limpeza'].map(x=>`<option>${x}</option>`).join('')}</select></div>
 <div class="field"><label>Unidade *</label><select name="unit">${['UN','PC','KG','M','M2','L','CX','PAR'].map(x=>`<option>${x}</option>`).join('')}</select></div>
 <div class="field"><label>Localização *</label><input name="location" maxlength="12" required></div>
 <div class="field"><label>Estoque inicial *</label><input name="stock" type="number" min="0" step=".01" value="0" required></div>
 <div class="field"><label>Estoque mínimo *</label><input name="min" type="number" min="0" step=".01" value="0" required></div>
 <div class="field"><label>Custo unitário *</label><input name="cost" type="number" min=".01" step=".01" required></div>
 </div><div class="form-actions"><button class="btn primary">Salvar material</button></div></form>`);
}

function movementModal(){
 modal('Registrar movimentação',`<form id="movementForm"><div class="form-grid">
 <div class="field"><label>Tipo de movimento *</label><select name="type"><option value="Entrada">Entrada</option><option value="Ajuste positivo">Ajuste positivo</option><option value="Ajuste negativo">Ajuste negativo</option></select></div>
 <div class="field"><label>Material *</label><select name="materialId">${db.materials.filter(m=>m.active).map(m=>`<option value="${m.id}">${m.code} — ${m.name} (saldo: ${m.stock})</option>`).join('')}</select></div>
 <div class="field"><label>Quantidade *</label><input name="qty" type="number" min=".01" step=".01" required></div>
 <div class="field"><label>Documento / Nota fiscal</label><input name="document"></div>
 <div class="field"><label>Custo unitário da entrada</label><input name="cost" type="number" min=".01" step=".01"></div>
 <div class="field full-field"><label>Motivo (obrigatório para ajustes)</label><textarea name="reason"></textarea></div>
 </div><div class="form-actions"><button class="btn primary">Registrar movimento</button></div></form>`);
}

function userModal(){
 modal('Cadastrar usuário',`<form id="userForm"><div class="form-grid">
 <div class="field"><label>Nome completo *</label><input name="name" required></div>
 <div class="field"><label>Matrícula *</label><input name="registration" maxlength="10" required></div>
 <div class="field"><label>E-mail *</label><input name="email" type="email" required></div>
 <div class="field"><label>Senha provisória *</label><input name="password" type="password" minlength="6" value="123456" required></div>
 <div class="field"><label>PIN pessoal de 4 dígitos *</label><input name="pin" type="password" inputmode="numeric" minlength="4" maxlength="4" pattern="[0-9]{4}" required></div>
 <div class="field"><label>Setor *</label><select name="sectorId" required>${db.sectors.filter(s=>s.active).map(s=>`<option value="${s.id}">${s.name}</option>`).join('')}</select></div>
 <div class="field"><label>Perfil *</label><select name="role">${Object.entries(profiles).map(([k,v])=>`<option value="${k}">${v}</option>`).join('')}</select></div>
 </div><div class="form-actions"><button class="btn primary">Cadastrar</button></div></form>`);
}

function sectorModal(){
 modal('Cadastrar setor',`<form id="sectorForm"><div class="form-grid">
 <div class="field"><label>Nome do setor *</label><input name="name" required></div>
 <div class="field"><label>Sigla *</label><input name="code" maxlength="6" required></div>
 <div class="field"><label>Centro de custo *</label><input name="cost" required></div>
 <div class="field"><label>Gestor responsável</label><select name="managerId"><option value="">Não definido</option>${db.users.filter(u=>u.role==='manager'&&u.active).map(u=>`<option value="${u.id}">${u.name}</option>`).join('')}</select></div>
 </div><div class="form-actions"><button class="btn primary">Salvar setor</button></div></form>`);
}

async function handleModalSubmit(e){
 const form=e.target;
 const ids=['decisionForm','separationForm','deliveryForm','materialForm','movementForm','userForm','sectorForm'];
 if(!ids.includes(form.id))return;
 e.preventDefault();
 const f=new FormData(form),id=form.dataset.id;
 const button=form.querySelector('button[type="submit"],button:not([type])');
 if(button){button.disabled=true;button.textContent='Salvando...';}
 try{
  if(form.id==='decisionForm'){
   await registrarAprovacao(id,'Reprovado',String(f.get('reason')||'').trim());
   return;
  }

  if(form.id==='separationForm'){
   const r=db.requests.find(x=>x.id===String(id));
   if(!r)throw new Error('Requisição não encontrada.');
   const itens=r.items.map((it,i)=>({
    idItem:it.idItem,
    quantidadeSeparada:Number(f.get('q'+i))
   }));
   if(itens.some((it,i)=>it.quantidadeSeparada>Math.min(r.items[i].approved-r.items[i].delivered,r.items[i].stock)||it.quantidadeSeparada<0)){
    throw new Error('Uma quantidade informada ultrapassa o limite disponível.');
   }
   const result=await api(`/api/requisicoes/${id}/separacao`,'POST',{usuarioId:currentUser.id,itens});
   await carregarRequisicoes();
   closeModal();render();toast(result.mensagem||'Separação registrada.');
   return;
  }

  if(form.id==='deliveryForm'){
   const result=await api(`/api/requisicoes/${id}/entrega`,'POST',{
    usuarioId:currentUser.id,matricula:String(f.get('registration')).trim(),
    pin:String(f.get('pin'))
   });
   await carregarTudo();
   closeModal();render();toast(result.mensagem||'Entrega registrada.');
   return;
  }

  if(form.id==='materialForm'){
   await api('/api/materiais','POST',{
    codigo:f.get('code').trim().toUpperCase(),
    descricao:f.get('name').trim(),categoria:f.get('category'),
    unidade:f.get('unit'),localizacao:f.get('location').trim(),
    estoque:Number(f.get('stock')),min:Number(f.get('min')),
    custo:Number(f.get('cost'))
   });
   await carregarMateriais();
   closeModal();render();toast('Material cadastrado com sucesso.');
   return;
  }

  if(form.id==='movementForm'){
   const type=f.get('type');
   const q=Number(f.get('qty'));
   if(!Number.isFinite(q)||q<=0)throw new Error('Informe uma quantidade válida.');
   if(type!=='Entrada'&&!String(f.get('reason')||'').trim())throw new Error('Informe o motivo do ajuste.');
   await api('/api/movimentacoes','POST',{
    materialId:Number(f.get('materialId')),usuarioId:currentUser.id,
    tipo:type==='Entrada'?'Entrada':'Ajuste',
    quantidade:q,documento:f.get('document'),
    custoUnitario:Number(f.get('cost')||0),
    motivo:(type==='Ajuste positivo'?'Ajuste positivo: ':'Ajuste negativo: ')+String(f.get('reason')||'')
   });
   if(type!=='Entrada'){
    // Ajustes são registrados como ajuste de saldo; a rota recebe a quantidade final.
    throw new Error('Para ajustes de saldo, utilize uma entrada ou solicite a configuração específica de ajuste no servidor. Nenhuma movimentação foi registrada.');
   }
   await carregarMateriais();await carregarMovimentacoes();
   closeModal();render();toast('Movimentação registrada.');
   return;
  }

  if(form.id==='userForm'){
   await api('/api/usuarios','POST',{
    nome:f.get('name'),matricula:f.get('registration'),
    email:f.get('email'),senha:f.get('password'),
    pin:f.get('pin'),setorId:Number(f.get('sectorId')),
    perfil:f.get('role')
   });
   await carregarUsuarios();
   closeModal();render();toast('Usuário cadastrado com sucesso.');
   return;
  }

  if(form.id==='sectorForm'){
   await api('/api/setores','POST',{
    nome:f.get('name'),sigla:f.get('code').toUpperCase(),
    centroCusto:f.get('cost'),gestorId:f.get('managerId')?Number(f.get('managerId')):null
   });
   await carregarSetores();
   closeModal();render();toast('Setor cadastrado com sucesso.');
   return;
  }
 }catch(err){
  console.error(err);toast(err.message||'Erro ao salvar.');
  if(button){button.disabled=false;button.textContent='Tentar novamente';}
 }
}

init();