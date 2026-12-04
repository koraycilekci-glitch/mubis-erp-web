import { eimzaKullanimi } from '../utils/musteriYilBilgileri'

export default function EimzaMusavirYildizi({ client }) {
  if (eimzaKullanimi(client) !== 'musavir') return null
  return <span className="ml-1 text-yellow-400" title="E-İmza kullanımı: Müşavir" aria-label="E-İmza kullanımı: Müşavir">★</span>
}
