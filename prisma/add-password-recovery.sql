BEGIN TRY
  BEGIN TRAN;
  ALTER TABLE [dbo].[User] ADD
    [recoveryAnswer1Hash] VARCHAR(100) NULL,
    [recoveryAnswer2Hash] VARCHAR(100) NULL,
    [authVersion] INT NOT NULL CONSTRAINT [User_authVersion_df] DEFAULT 0;
  CREATE TABLE [dbo].[RecoveryLimit] (
    [key] VARCHAR(64) NOT NULL,
    [attempts] INT NOT NULL,
    [expiresAt] DATETIME2 NOT NULL,
    CONSTRAINT [RecoveryLimit_pkey] PRIMARY KEY CLUSTERED ([key])
  );
  COMMIT TRAN;
END TRY
BEGIN CATCH
  IF @@TRANCOUNT > 0 ROLLBACK TRAN;
  THROW;
END CATCH;
