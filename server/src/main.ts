import 'reflect-metadata';
import { BaseExceptionFilter, NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { ArgumentsHost, Catch, ServiceUnavailableException, ValidationPipe } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import dotenv from 'dotenv';

dotenv.config();

@Catch(Prisma.PrismaClientKnownRequestError)
class DatabaseTimeoutFilter extends BaseExceptionFilter {
  catch(error: Prisma.PrismaClientKnownRequestError, host: ArgumentsHost) {
    if (error.code !== 'P1008' && error.code !== 'P2024') return super.catch(error, host);
    const req = host.switchToHttp().getRequest();
    console.warn('数据库等待超时', error.code, req.method, req.route?.path, error.meta?.modelName);
    super.catch(new ServiceUnavailableException('数据库繁忙，操作超时。请稍后刷新并核对操作结果。'), host);
  }
}

async function bootstrap() {
  const rootModule = (await import('./app.module')).AppModule;
  const app = await NestFactory.create<NestExpressApplication>(rootModule);
  app.enableShutdownHooks();
  app.useGlobalFilters(new DatabaseTimeoutFilter(app.getHttpAdapter()));
  app.useBodyParser('json', { limit: '2mb' });

  app.enableCors({
    origin: process.env.CLIENT_URL || 'http://localhost:3000',
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
    credentials: true,
  });

  app.useGlobalPipes(new ValidationPipe({ transform: true, whitelist: true }));

  const port = process.env.PORT || 3001;
  await app.listen(port, process.env.HOST || '127.0.0.1');

  console.log(`
  海外涉华快讯服务启动成功
  📡 Server running on http://localhost:${port}
  Mode: ${process.env.RADAR_MODE === 'legacy' ? 'legacy' : 'news'}
  `);
}

bootstrap();
