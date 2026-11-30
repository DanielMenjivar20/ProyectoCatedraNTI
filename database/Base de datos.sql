use SGC_DB



CREATE TABLE Roles (
    IdRol INT IDENTITY(1,1) PRIMARY KEY,
    NombreRol NVARCHAR(50) NOT NULL UNIQUE,
    Descripcion NVARCHAR(200) NULL
);

CREATE TABLE Usuarios (
    IdUsuario INT IDENTITY(1,1) PRIMARY KEY,
    NombreCompleto NVARCHAR(120) NOT NULL,
    UsuarioLogin NVARCHAR(60) NOT NULL UNIQUE,
    Correo NVARCHAR(120) NOT NULL UNIQUE,
    PasswordHash NVARCHAR(255) NOT NULL,
    IdRol INT NOT NULL,
    Activo BIT NOT NULL DEFAULT 1,
    FechaCreacion DATETIME2 NOT NULL DEFAULT SYSDATETIME(),
    CONSTRAINT FK_Usuarios_Roles FOREIGN KEY (IdRol) REFERENCES Roles(IdRol)
);

CREATE TABLE Procesos (
    IdProceso INT IDENTITY(1,1) PRIMARY KEY,
    CodigoProceso NVARCHAR(20) NOT NULL UNIQUE,
    NombreProceso NVARCHAR(120) NOT NULL,
    Area NVARCHAR(100) NOT NULL,
    IdResponsable INT NULL,
    Activo BIT NOT NULL DEFAULT 1,
    CONSTRAINT FK_Procesos_Usuarios FOREIGN KEY (IdResponsable) REFERENCES Usuarios(IdUsuario)
);

CREATE TABLE Documentos (
    IdDocumento INT IDENTITY(1,1) PRIMARY KEY,
    CodigoDocumento NVARCHAR(30) NOT NULL UNIQUE,
    Titulo NVARCHAR(180) NOT NULL,
    TipoDocumento NVARCHAR(30) NOT NULL,
    IdProceso INT NOT NULL,
    VersionActual NVARCHAR(20) NOT NULL DEFAULT '1.0',
    Estado NVARCHAR(25) NOT NULL DEFAULT 'Borrador',
    PalabrasClave NVARCHAR(250) NULL,
    RutaArchivo NVARCHAR(300) NULL,
    IdCreador INT NOT NULL,
    IdAprobador INT NULL,
    FechaAprobacion DATETIME2 NULL,
    FechaCreacion DATETIME2 NOT NULL DEFAULT SYSDATETIME(),
    FechaActualizacion DATETIME2 NOT NULL DEFAULT SYSDATETIME(),
    CONSTRAINT FK_Documentos_Procesos FOREIGN KEY (IdProceso) REFERENCES Procesos(IdProceso),
    CONSTRAINT FK_Documentos_Creador FOREIGN KEY (IdCreador) REFERENCES Usuarios(IdUsuario),
    CONSTRAINT FK_Documentos_Aprobador FOREIGN KEY (IdAprobador) REFERENCES Usuarios(IdUsuario),
    CONSTRAINT CHK_Documentos_Tipo CHECK (TipoDocumento IN ('Manual', 'Procedimiento', 'Instructivo', 'Registro')),
    CONSTRAINT CHK_Documentos_Estado CHECK (Estado IN ('Borrador', 'En Revision', 'Aprobado', 'Obsoleto'))
);

CREATE TABLE VersionesDocumento (
    IdVersion INT IDENTITY(1,1) PRIMARY KEY,
    IdDocumento INT NOT NULL,
    NumeroVersion NVARCHAR(20) NOT NULL,
    EstadoVersion NVARCHAR(25) NOT NULL,
    DescripcionCambio NVARCHAR(500) NOT NULL,
    RutaArchivo NVARCHAR(300) NULL,
    IdAutor INT NOT NULL,
    FechaCambio DATETIME2 NOT NULL DEFAULT SYSDATETIME(),
    CONSTRAINT FK_Versiones_Documentos FOREIGN KEY (IdDocumento) REFERENCES Documentos(IdDocumento),
    CONSTRAINT FK_Versiones_Usuarios FOREIGN KEY (IdAutor) REFERENCES Usuarios(IdUsuario),
    CONSTRAINT CHK_Versiones_Estado CHECK (EstadoVersion IN ('Aprobado', 'Obsoleto'))
);

CREATE TABLE HistorialEstados (
    IdHistorial INT IDENTITY(1,1) PRIMARY KEY,
    IdDocumento INT NOT NULL,
    EstadoAnterior NVARCHAR(25) NULL,
    EstadoNuevo NVARCHAR(25) NOT NULL,
    Observacion NVARCHAR(400) NULL,
    IdUsuario INT NOT NULL,
    FechaEvento DATETIME2 NOT NULL DEFAULT SYSDATETIME(),
    CONSTRAINT FK_Historial_Documentos FOREIGN KEY (IdDocumento) REFERENCES Documentos(IdDocumento),
    CONSTRAINT FK_Historial_Usuarios FOREIGN KEY (IdUsuario) REFERENCES Usuarios(IdUsuario)
);

INSERT INTO Roles (NombreRol, Descripcion) VALUES
('Administrador', 'Aprueba documentos y administra usuarios y roles'),
('Auditor Interno', 'Consulta documentos y su historial/versiones sin modificarlos'),
('Responsable de Proceso', 'Crea y edita documentos de su proceso'),
('Usuario Lector', 'Solo consulta documentos en estado Aprobado');


INSERT INTO Usuarios (NombreCompleto, UsuarioLogin, Correo, PasswordHash, IdRol, Activo)
VALUES (
  'Administrador',
  'administrador',
  'administrador@gmail.com',
  '',
  (SELECT IdRol FROM Roles WHERE NombreRol = 'Administrador'),
  1
);


-- Ajustá los nombres de tabla y columnas a tu esquema real (ej. Usuarios, Nombre, Correo, PasswordHash, Rol, Activo)
INSERT INTO Usuarios (Nombre, Correo, PasswordHash, Rol, Activo)
VALUES (
  'Administrador SGC',
  'admin@sgc.local',
  '$2b$10$REEMPLAZA_ESTO_CON_UN_HASH_DE_BCRYPTJS',
  'administrador',
  1
);