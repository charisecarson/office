<?php
/**
 * Главная клиента: его проекты, только чтение.
 *
 * @package Office\App
 *
 * @var array<string,mixed> $args Экран.
 */

defined( 'ABSPATH' ) || exit;

$office_projects = $args['data']['projects'];
$office_tasks    = array_sum( array_column( $office_projects, 'tasks' ) );
?>
<main class="main" id="main">
	<?php office_mbar(); ?>

	<section class="setp" aria-label="Сводка">
		<div class="setp__p">
			<div class="prop"><span class="prop__l">Проекты</span><span class="prop__v"><?php echo (int) count( $office_projects ); ?></span></div>
			<div class="prop"><span class="prop__l">Задачи</span><span class="prop__v"><?php echo (int) $office_tasks; ?></span></div>
		</div>
	</section>

	<div class="pathbar">
		<nav aria-label="Путь">
			<ol class="crumbs">
				<li aria-current="page">Главная</li>
			</ol>
		</nav>
	</div>

	<header class="ttl">
		<h1 class="page-title">Проекты</h1>
		<span class="ttl__meta"><?php echo esc_html( office_count( count( $office_projects ), 'проект', 'проекта', 'проектов' ) . ', ' . office_count( (int) $office_tasks, 'задача', 'задачи', 'задач' ) ); ?></span>
	</header>

	<div class="page">

		<?php if ( ! $office_projects ) : ?>
			<section class="group">
				<div class="panel empty">
					<p>Пока нет проектов, к которым открыт доступ.</p>
				</div>
			</section>
		<?php else : ?>
			<section class="group" aria-label="Проекты">
				<ul class="panel">
					<?php
					foreach ( $office_projects as $office_p ) {
						office_project_row( $office_p, false );
					}
					?>
				</ul>
			</section>
		<?php endif; ?>

	</div>
</main>
