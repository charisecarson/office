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
	<div class="page">

		<header class="page-head">
			<div class="page-head__top">
				<?php echo office_nav_toggle(); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>
			</div>
			<div class="page-head__title-row">
				<h1 class="page-title">Проекты</h1>
			</div>
			<p class="page-head__meta">
				<?php echo esc_html( office_count( count( $office_projects ), 'проект', 'проекта', 'проектов' ) . ', ' . office_count( (int) $office_tasks, 'задача', 'задачи', 'задач' ) ); ?>
			</p>
		</header>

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
