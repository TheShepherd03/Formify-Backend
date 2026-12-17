import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createApp } from './app.setup';
import { AppConfig } from './config/configuration';

async function bootstrap(): Promise<void> {
  const app = await createApp();
  const config = app.get<ConfigService<AppConfig, true>>(ConfigService);
  const port = config.get('port', { infer: true });

  await app.listen(port);
  new Logger('Bootstrap').log(
    `Formify API listening on http://localhost:${port}/api (${config.get('nodeEnv', { infer: true })})`,
  );
}

void bootstrap();
