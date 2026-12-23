BEGIN TRY
  BEGIN TRAN;
  ALTER TABLE [dbo].[Lease]
    ADD [createdAt] DATETIME2 NOT NULL CONSTRAINT [Lease_createdAt_df] DEFAULT CURRENT_TIMESTAMP;
  EXEC sys.sp_executesql N'UPDATE [dbo].[Lease] SET [createdAt] = ''1900-01-01T00:00:00''';
  CREATE TABLE [dbo].[AutomationState] (
    [name] VARCHAR(50) NOT NULL,
    [enabledAt] DATETIME2 NOT NULL,
    [backfillCompleted] BIT NOT NULL CONSTRAINT [AutomationState_backfillCompleted_df] DEFAULT 0,
    CONSTRAINT [AutomationState_pkey] PRIMARY KEY CLUSTERED ([name])
  );
  COMMIT TRAN;
END TRY
BEGIN CATCH
  IF @@TRANCOUNT > 0 ROLLBACK TRAN;
  THROW;
END CATCH;
