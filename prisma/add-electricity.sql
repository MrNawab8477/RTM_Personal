ALTER TABLE [dbo].[Invoice]
ADD [electricityUnits] INT NOT NULL CONSTRAINT [Invoice_electricityUnits_df] DEFAULT 0;
