import { ligaWhatsApp, TELEFONO, telBonito } from '../contacto';
import { IcoWhats, IcoTel } from '../iconos';

// 💬 ¿Necesitas ayuda? WhatsApp de atención y llamada (Inicio y Cuenta)
export default function Contacto({ cliente, compacto }) {
  return (
    <div className={`contacto${compacto ? ' compacto' : ''}`}>
      <div className="contacto-tit"><b>¿Necesitas ayuda?</b><small>Dudas de tu pedido, crédito o atención personalizada</small></div>
      <div className="contacto-btns">
        <a className="c-whats" href={ligaWhatsApp(cliente)} target="_blank" rel="noreferrer"><IcoWhats /> WhatsApp</a>
        <a className="c-tel" href={`tel:${TELEFONO}`}><IcoTel size={19} /> {telBonito(TELEFONO)}</a>
      </div>
    </div>
  );
}
