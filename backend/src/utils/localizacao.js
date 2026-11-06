function lerCoordenada(valor, minimo, maximo) {
  if (valor === undefined || valor === null || valor === "") {
    return { vazia: true };
  }

  const numero = typeof valor === "number" ? valor : Number(valor);

  if (!Number.isFinite(numero) || numero < minimo || numero > maximo) {
    return { erro: true };
  }

  return { valor: numero };
}

function distanciaEmKm(latitude1, longitude1, latitude2, longitude2) {
  const radianos = (graus) => (graus * Math.PI) / 180;
  const diferencaLatitude = radianos(latitude2 - latitude1);
  const diferencaLongitude = radianos(longitude2 - longitude1);
  const a =
    Math.sin(diferencaLatitude / 2) ** 2 +
    Math.cos(radianos(latitude1)) *
      Math.cos(radianos(latitude2)) *
      Math.sin(diferencaLongitude / 2) ** 2;

  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

module.exports = { lerCoordenada, distanciaEmKm };
