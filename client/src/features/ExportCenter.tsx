export function centerName(id?: string) {
  return id==='haAn'?'Hạ An':id==='mamXanh'?'Mầm Xanh':'Chưa chọn cơ sở';
}

export function ExportCenter({value,onChange,disabled}:{value:string;onChange:(v:string)=>void;disabled:boolean}){
  return <label>Cơ sở trực thuộc *
    <select required disabled={disabled} value={value} onChange={e=>onChange(e.target.value)}>
      <option value="">Chọn cơ sở</option>
      <option value="haAn">Hạ An</option>
      <option value="mamXanh">Mầm Xanh</option>
    </select>
  </label>;
}
