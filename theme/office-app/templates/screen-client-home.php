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
					<?php foreach ( $office_projects as $office_p ) : ?>
						<li><a class="row row--lg" href="<?php echo esc_url( $office_p['url'] ); ?>"><span class="row__text"><?php echo esc_html( $office_p['title'] ); ?></span><?php echo office_new_pill( (int) $office_p['unread'] ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?><span class="stats">
							<?php
							foreach ( OFFICE_APP_STATUSES as $office_status => $office_label ) :
								$office_n = (int) $office_p['counts'][ $office_status ];
								?>
								<span class="stat"<?php echo 0 === $office_n ? ' data-zero' : ''; ?> data-tip="<?php echo esc_attr( $office_label . ': ' . $office_n ); ?>"><span class="st-dot" data-status="<?php echo esc_attr( $office_status ); ?>"></span><span class="sr"><?php echo esc_html( $office_label ); ?>:</span><?php echo (int) $office_n; ?></span>
							<?php endforeach; ?>
						</span><span class="row__time"><span class="sr">Изменён</span> <?php echo esc_html( office_when( $office_p['activity_at'] ) ); ?></span></a></li>
					<?php endforeach; ?>
				</ul>
			</section>
		<?php endif; ?>

	</div>
</main>
