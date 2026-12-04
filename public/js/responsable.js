// Ventanas modales (<dialog>) para crear y editar procesos, documentos y versiones.
document.addEventListener('click', (evento) => {
  const botonEliminar = evento.target.closest('[data-eliminar]');
  if (botonEliminar) {
    abrirModalEliminar(botonEliminar);
    return;
  }

  const botonQueAbre = evento.target.closest('[data-abrir-modal]');
  if (botonQueAbre) {
    abrirModal(botonQueAbre);
    return;
  }

  const botonQueCierra = evento.target.closest('[data-cerrar-modal]');
  if (botonQueCierra) {
    botonQueCierra.closest('dialog').close();
    return;
  }

  // Clic en el fondo oscuro cierra la ventana
  if (evento.target instanceof HTMLDialogElement) {
    evento.target.close();
  }
});

// Ventana de confirmación para eliminar (misma que usa el administrador en Usuarios y Roles).
function abrirModalEliminar(boton) {
  const ventana = document.getElementById('modalEliminar');
  ventana.querySelector('[data-eliminar-titulo]').textContent = boton.dataset.titulo || 'Eliminar';
  ventana.querySelector('[data-eliminar-form]').action = boton.dataset.accion;

  const texto = ventana.querySelector('[data-eliminar-texto]');
  const nombre = document.createElement('strong');
  nombre.textContent = boton.dataset.nombre;
  const codigo = document.createElement('code');
  codigo.textContent = boton.dataset.codigo;
  texto.replaceChildren(
    `¿Seguro que deseas eliminar ${boton.dataset.etiqueta || 'este registro'} `,
    nombre,
    ' (',
    codigo,
    ')?'
  );
  ventana.showModal();
}

function abrirModal(boton) {
  const ventana = document.getElementById(boton.dataset.abrirModal);
  const formulario = ventana.querySelector('form');
  const valores = boton.dataset.valores ? JSON.parse(boton.dataset.valores) : {};
  const camposBloqueados = (boton.dataset.bloquear || '').split(',').filter(Boolean);
  const esEdicion = Boolean(boton.dataset.accion);

  formulario.reset();
  formulario.action = boton.dataset.accion || formulario.dataset.accionCrear;
  ventana.querySelector('[data-titulo-modal]').textContent = boton.dataset.titulo || ventana.querySelector('[data-titulo-modal]').dataset.tituloCrear;

  Array.from(formulario.elements).forEach((campo) => {
    if (!campo.name) return;
    if (valores[campo.name] !== undefined && campo.type !== 'file') campo.value = valores[campo.name];
    campo.disabled = camposBloqueados.includes(campo.name);
  });

  // Campos informativos de la versión: siempre de solo lectura
  ['versionVisible', 'versionNueva'].forEach((nombre) => {
    if (formulario.elements[nombre]) formulario.elements[nombre].disabled = true;
  });

  const botonGuardar = formulario.querySelector('[data-texto-crear]');
  if (botonGuardar) botonGuardar.textContent = esEdicion ? botonGuardar.dataset.textoEditar : botonGuardar.dataset.textoCrear;

  ventana.showModal();
}

// Abre automáticamente "Nuevo ..." (?nuevo=1) o el formulario de corrección (?editar=ID) cuando se llega desde otra pantalla.
window.addEventListener('DOMContentLoaded', () => {
  const parametros = new URLSearchParams(window.location.search);
  if (parametros.get('nuevo') === '1') {
    const botonNuevo = document.querySelector('.btn-nuevo');
    if (botonNuevo) botonNuevo.click();
  }
  const idParaEditar = parametros.get('editar');
  if (idParaEditar) {
    const botonEditar = document.querySelector(`[data-abrir-modal="modalDocumento"][data-id="${CSS.escape(idParaEditar)}"]`);
    if (botonEditar) botonEditar.click();
  }
});

// Aplica el ancho y el color de las barras de estado del panel principal.
// Se hace aquí para no mezclar etiquetas EJS dentro del atributo style (el editor las marca como error).
window.addEventListener('DOMContentLoaded', () => {
  document.querySelectorAll('.bar-fill[data-ancho]').forEach((barra) => {
    barra.style.width = `${barra.dataset.ancho}%`;
    barra.style.backgroundColor = barra.dataset.color;
  });
});
