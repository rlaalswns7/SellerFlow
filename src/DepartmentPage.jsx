import React from "react";
import WorkspaceAI from "./WorkspaceAI.jsx";

export default function DepartmentPage({department,children,openPage,visuals}) {
  return <div className="departmentPage" data-scope={department.scope} data-department={department.name}>
    <header className="departmentHero">
      <div className="departmentMark" aria-hidden="true"><span>{department.icon}</span></div>
      <div><h1>{department.name}</h1><p>{department.subtitle}</p></div>
      <button className="secondary" onClick={()=>openPage("커머스 센터")}>운영 센터</button>
    </header>
    {visuals}
    <WorkspaceAI scope={department.scope} />
    <div className="departmentTools">{children}</div>
  </div>;
}

export function DepartmentTool({label,children}) {
  return <details className="panel commerceStation departmentDetail"><summary>{label}</summary>{children}</details>;
}
