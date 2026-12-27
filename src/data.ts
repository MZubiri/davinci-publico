export const whatsapp = (message: string, phone = "51998156423") =>
  "https://wa.me/" + phone + "?text=" + encodeURIComponent(message);
export const levels = [
  [
    "Primaria",
    "5.º y 6.º de primaria",
    "Refuerza las operaciones básicas, la comprensión de textos y el razonamiento con problemas cotidianos.",
  ],
  [
    "Secundaria",
    "1.º y 2.º de secundaria",
    "Afianza las bases de álgebra, geometría y ciencias con ejercicios guiados.",
  ],
  [
    "Secundaria",
    "3.º y 4.º de secundaria",
    "Practica ecuaciones, física y química con problemas de dificultad progresiva.",
  ],
  [
    "Preuniversitario",
    "5.º de secundaria y Pre",
    "Prepárate para el examen de admisión con razonamiento matemático, habilidad verbal y simulacros.",
  ],
];
export const guides = [
  [
    "Carreras",
    "¿Cómo elegir una carrera?",
    "Anota tres actividades que disfrutas. Busca dos carreras relacionadas y compara sus cursos de primer año. Conversa con un egresado sobre su jornada habitual antes de decidir.",
    "Explorar Mi Carrera",
    "https://micarrera.trabajo.gob.pe/",
  ],
  [
    "Universidades",
    "Compara tus opciones de estudio",
    "Verifica el licenciamiento, la sede y la modalidad. Luego compara las mallas curriculares, el costo de transporte y los requisitos de admisión.",
    "Consultar SUNEDU",
    "https://www.sunedu.gob.pe/lista-de-universidades-licenciadas/",
  ],
  [
    "Becas",
    "Prepara tu postulación a una beca",
    "Lee las bases vigentes, revisa los requisitos académicos y reúne tus constancias. Anota la fecha de cierre y conserva el cargo de tu solicitud.",
    "Ver convocatorias de Pronabec",
    "https://www.gob.pe/pronabec",
  ],
];
