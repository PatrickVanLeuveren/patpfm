function topbar(active, admin){
  const items = admin ? ['Users','Categories','Calculations','Nudge rules','Streams','Audit log']
                      : ['Home','Insights','Outlook','Calculations','Nudges','Accounts'];
  document.write('<div class="top"><div class="logo">patpfm'+(admin?' <span class="badge p">Admin</span>':'')+'</div><div class="nav">'+
    items.map(i=>'<a class="'+(i===active?'on':'')+'">'+i+'</a>').join('')+'</div><div class="me">PV</div></div>');
}
