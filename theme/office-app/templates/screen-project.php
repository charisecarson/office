<?php
/**
 * Проект: на шаге 3.1 только шапка и направления. Дерево задач — шаг 3.2.
 *
 * @package Office\App
 *
 * @var array<string,mixed> $args Экран.
 */

defined( 'ABSPATH' ) || exit;

$office_project = $args['data']['project'];
$office_group   = $office_project['group_id'] ? Office\Core\Groups::get( (int) $office_project['group_id'] ) : null;
$office_base    = home_url( '/project/' . (int) $office_project['id'] . '/' );
?>
<main class="main" id="main">
	<div class="page">

		<header class="page-head">
			<div class="page-head__top">
				<?php echo office_nav_toggle(); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>
				<nav aria-label="Путь">
					<ol class="crumbs">
						<li><a href="<?php echo esc_url( home_url( '/' ) ); ?>">Проекты</a></li>
					</ol>
				</nav>
			</div>

			<div class="page-head__title-row">
				<h1 class="page-title"><?php echo esc_html( $office_project['title'] ); ?></h1>
				<?php if ( $office_group ) : ?>
					<span class="chip chip--static"><?php echo esc_html( $office_group['name'] ); ?></span>
				<?php endif; ?>
			</div>
			<p class="page-head__meta">
				<?php
				echo esc_html(
					office_count( (int) $office_project['tasks'], 'задача', 'задачи', 'задач' )
					. ', изменён ' . office_when( $office_project['activity_at'] )
				);
				?>
			</p>

			<nav class="tabs" aria-label="Разделы проекта">
				<a class="tabs__item" href="<?php echo esc_url( $office_base ); ?>" aria-current="page">Задачи</a>
				<a class="tabs__item" href="<?php echo esc_url( $office_base . 'board/' ); ?>">Канбан</a>
				<a class="tabs__item" href="<?php echo esc_url( $office_base . 'wall/' ); ?>">Сводная</a>
			</nav>
		</header>

		<?php foreach ( $office_project['directions'] as $office_dir ) : ?>
			<section class="group" aria-labelledby="d<?php echo (int) $office_dir['id']; ?>-title">
				<div class="block__head">
					<h2 class="section-title" id="d<?php echo (int) $office_dir['id']; ?>-title"><?php echo esc_html( $office_dir['title'] ); ?></h2>
				</div>
				<div class="panel empty">
					<p>Задачи и их добавление появятся на шаге 3.2.</p>
				</div>
			</section>
		<?php endforeach; ?>

	</div>
</main>
