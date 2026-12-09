# SRM — AgroMáquinas Vale Verde

## Como executar
1. Baixe e extraia a pasta `SRM_AgroMaquinas`.
2. Abra a pasta no Visual Studio Code.
3. Abra o arquivo `index.html` no navegador (clique duas vezes nele).
4. Não é necessário instalar banco de dados, servidor ou extensões.

## Acessos de demonstração
Senha inicial: `123456`

- Administrador: admin@valeverde.com
- Requisitante: requisitante@valeverde.com
- Gestor: gestor@valeverde.com
- Almoxarife: almox@valeverde.com
- Coordenador: coord@valeverde.com

## Arquivos
- `index.html`: estrutura das páginas.
- `style.css`: aparência e responsividade.
- `app.js`: dados, regras e funcionalidades.

## Observação importante
Esta é uma versão didática local. Os dados ficam no `localStorage` do navegador. Não é adequada para uso empresarial real: usuários podem manipular dados pelo navegador, senhas não têm proteção de servidor, e não há sincronização entre computadores. O documento original exige validação de permissões no back-end e hash seguro de senhas; esses requisitos não podem ser garantidos em uma aplicação somente front-end.

Para reiniciar os dados de demonstração, abra o console do navegador (F12) e execute:
`localStorage.removeItem('srm_db'); location.reload();`
